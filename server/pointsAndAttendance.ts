import { db, logAudit, logTechnical } from './db.ts';
import { getAcademyDateString, getCairoHourMinute } from './security.ts';
import { broadcastNotificationToRoles, broadcastNotificationToUser } from './realtime.ts';
import { getAcademyDayStatus } from './reports.ts';
import { triggerInstantAbsenceWhatsappInBackground } from './whatsappBridge.ts';
import { roundToOneDecimal } from './wirdScoring.ts';
import { evaluateAndAwardStudentBadges, recomputeStudentStreak } from './badgesAndStreaks.ts';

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
  transactions: Array<{
    id: number;
    student_id: number;
    category: string;
    wallet_scope: 'both' | 'rewards_only' | 'leaderboard_only';
    amount: number;
    attendance_date: string | null;
    reference_id: string | null;
    reason: string;
    created_by_role: string;
    created_by_label: string;
    reversed_transaction_id: number | null;
    created_at: string;
  }>;
}

export async function getStudentPointsSummary(studentId: number): Promise<PointsSummary> {
  const agg = (await db.get<{
    leaderboardBalance: number;
    rewardsBalance: number;
    spentOnRewards: number;
    memorizationPoints: number;
    repetitionDeductions: number;
    absenceDeductions: number;
    rewards: number;
    adminAdjustments: number;
    reversals: number;
  }>(
    `SELECT
      COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'leaderboard_only') THEN amount ELSE 0 END), 0) AS "leaderboardBalance",
      COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'rewards_only') THEN amount ELSE 0 END), 0) AS "rewardsBalance",
      COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') = 'rewards_only' AND amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS "spentOnRewards",
      COALESCE(SUM(CASE WHEN category = 'memorization' THEN amount ELSE 0 END), 0) AS "memorizationPoints",
      COALESCE(SUM(CASE WHEN category = 'repetition_deduction' THEN amount ELSE 0 END), 0) AS "repetitionDeductions",
      COALESCE(SUM(CASE WHEN category = 'absence_deduction' THEN amount ELSE 0 END), 0) AS "absenceDeductions",
      COALESCE(SUM(CASE WHEN category = 'reward' THEN amount ELSE 0 END), 0) AS "rewards",
      COALESCE(SUM(CASE WHEN category = 'admin_adjustment' AND COALESCE(wallet_scope, 'both') != 'rewards_only' THEN amount ELSE 0 END), 0) AS "adminAdjustments",
      COALESCE(SUM(CASE WHEN category = 'reversal' THEN amount ELSE 0 END), 0) AS "reversals"
    FROM points_transactions
    WHERE student_id = ?`,
    studentId
  )) || {
    leaderboardBalance: 0,
    rewardsBalance: 0,
    spentOnRewards: 0,
    memorizationPoints: 0,
    repetitionDeductions: 0,
    absenceDeductions: 0,
    rewards: 0,
    adminAdjustments: 0,
    reversals: 0,
  };

  const pendingRow = await db.get<{ pendingCost: number }>(
    `SELECT COALESCE(SUM(points_cost), 0) AS "pendingCost"
     FROM reward_requests
     WHERE student_id = ? AND status = 'pending'`,
    studentId
  );

  const transactions = await db.all<PointsSummary['transactions'][number]>(
    `SELECT id, student_id, category, COALESCE(wallet_scope, 'both') AS wallet_scope, amount, attendance_date, reference_id, reason,
            created_by_role, created_by_label, reversed_transaction_id, created_at
     FROM points_transactions
     WHERE student_id = ?
     ORDER BY created_at DESC, id DESC`,
    studentId
  );

  const leaderboardBalance = roundToOneDecimal(Number(agg.leaderboardBalance || 0));
  const rewardsBalance = roundToOneDecimal(Number(agg.rewardsBalance || 0));
  const pendingRewardsCost = roundToOneDecimal(Number(pendingRow?.pendingCost || 0));
  const availableRewardsBalance = roundToOneDecimal(rewardsBalance - pendingRewardsCost);

  return {
    balance: leaderboardBalance,
    leaderboardBalance,
    rewardsBalance,
    pendingRewardsCost,
    availableRewardsBalance,
    spentOnRewards: roundToOneDecimal(Number(agg.spentOnRewards || 0)),
    memorizationPoints: roundToOneDecimal(Number(agg.memorizationPoints || 0)),
    repetitionDeductions: roundToOneDecimal(Number(agg.repetitionDeductions || 0)),
    absenceDeductions: roundToOneDecimal(Number(agg.absenceDeductions || 0)),
    rewards: roundToOneDecimal(Number(agg.rewards || 0)),
    adminAdjustments: roundToOneDecimal(Number(agg.adminAdjustments || 0)),
    reversals: roundToOneDecimal(Number(agg.reversals || 0)),
    transactions: transactions.map((t) => ({
      ...t,
      wallet_scope: (t.wallet_scope || 'both') as 'both' | 'rewards_only' | 'leaderboard_only',
      amount: roundToOneDecimal(Number(t.amount || 0)),
    })),
  };
}

export async function createNotification(params: {
  userId: number;
  targetRole?: string;
  roleTarget?: string | null;
  title: string;
  body: string;
  type?: string;
  link?: string | null;
}): Promise<void> {
  const now = new Date().toISOString();
  const effectiveRoleTarget = params.roleTarget ?? params.targetRole ?? 'student';
  const info = await db.run(
    `INSERT INTO notifications (user_id, target_role, role_target, title, body, type, link, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    params.userId,
    effectiveRoleTarget,
    effectiveRoleTarget,
    params.title,
    params.body,
    params.type ?? 'info',
    params.link ?? null,
    now
  );

  broadcastNotificationToUser(params.userId, {
    id: info.lastInsertRowid,
    user_id: params.userId,
    target_role: effectiveRoleTarget,
    role_target: effectiveRoleTarget,
    title: params.title,
    body: params.body,
    type: params.type ?? 'info',
    link: params.link ?? null,
    is_read: 0,
    created_at: now,
  });
}

export async function notifyRoles(params: {
  roles: Array<'sheikh' | 'team' | 'teacher' | 'student'>;
  title: string;
  body: string;
  type?: string;
  link?: string | null;
}): Promise<void> {
  const now = new Date().toISOString();
  const uniqueRoles = Array.from(new Set(params.roles));
  if (uniqueRoles.length === 0) return;

  for (const role of uniqueRoles) {
    const info = await db.run(
      `INSERT INTO notifications (user_id, target_role, role_target, title, body, type, link, is_read, created_at)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, 0, ?)`,
      role,
      role,
      params.title,
      params.body,
      params.type ?? 'info',
      params.link ?? null,
      now
    );

    broadcastNotificationToRoles([role], {
      id: info.lastInsertRowid,
      user_id: null,
      target_role: role,
      role_target: role,
      title: params.title,
      body: params.body,
      type: params.type ?? 'info',
      link: params.link ?? null,
      is_read: 0,
      created_at: now,
    });
  }
}

export async function markStudentAttendance(params: {
  studentId: number;
  attendanceDate: string;
  status: 'present' | 'absent' | 'excused' | 'late';
  reason?: string;
  preserveLate?: boolean;
  recordedByRole: 'sheikh' | 'teacher' | 'team' | 'system';
  recordedById?: number | null;
  recordedByLabel: string;
  isAuto?: boolean;
  impersonationSessionId?: number | null;
}): Promise<{
  status: string;
  isLate: boolean;
  wasAlreadyAbsent: boolean;
  absencePointsDeducted: number;
  deductionApplied: boolean;
  alreadyDeducted: boolean;
  reversalApplied: boolean;
  lateDeductionApplied: boolean;
  alreadyLateDeducted: boolean;
  lateReversalApplied: boolean;
}> {
  const studentRow = await db.get<{ id: number }>(
    `SELECT id FROM users WHERE id = ? AND role = 'student'`,
    params.studentId
  );
  if (!studentRow) {
    throw new Error('لم يتم العثور على الطالب المطلوب لتسجيل الحضور.');
  }

  const LATE_DEDUCTION_POINTS = 10;

  const result = await db.transaction(async (tx) => {
    const now = new Date().toISOString();
    const settings = await tx.get<{ absence_deduction_points: number }>(
      'SELECT absence_deduction_points FROM platform_settings WHERE id = 1'
    );
    const configuredDeduction = Number(settings?.absence_deduction_points);
    const absPoints = Number.isFinite(configuredDeduction) && configuredDeduction > 0 ? configuredDeduction : 20;
    const deductionAmount = -Math.abs(roundToOneDecimal(absPoints));
    const absenceLedgerAmountInt = -Math.max(1, Math.round(Math.abs(deductionAmount)));

    const existingAtt = await tx.get<{ status: string; is_late?: number; reason: string | null }>(
      `SELECT status, is_late, reason FROM attendance_records WHERE student_id = ? AND attendance_date = ?`,
      params.studentId,
      params.attendanceDate
    );

    const dbStatus: 'present' | 'absent' | 'excused' =
      params.status === 'late' ? 'present' : params.status;
    const keepExistingLate =
      params.status === 'present' &&
      Boolean(params.preserveLate) &&
      existingAtt?.status === 'present' &&
      Boolean(existingAtt?.is_late);
    const isLateFlag = params.status === 'late' || keepExistingLate ? 1 : 0;
    const effectiveReason =
      params.status === 'late'
        ? params.reason?.trim() || 'تأخر عن الحصة (-10 نقاط)'
        : keepExistingLate
        ? existingAtt?.reason || 'تأخر عن الحصة (-10 نقاط)'
        : params.reason ?? null;

    await tx.run(
      `INSERT INTO attendance_records (
        student_id, attendance_date, status, is_late, reason, recorded_by_role, recorded_by_label, is_auto, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(student_id, attendance_date) DO UPDATE SET
        status = excluded.status,
        is_late = excluded.is_late,
        reason = excluded.reason,
        recorded_by_role = excluded.recorded_by_role,
        recorded_by_label = excluded.recorded_by_label,
        is_auto = excluded.is_auto,
        updated_at = excluded.updated_at`,
      params.studentId,
      params.attendanceDate,
      dbStatus,
      isLateFlag,
      effectiveReason,
      params.recordedByRole,
      params.recordedByLabel,
      params.isAuto ? 1 : 0,
      now,
      now
    );

    let deductionApplied = false;
    let alreadyDeducted = false;
    let reversalApplied = false;
    let lateDeductionApplied = false;
    let alreadyLateDeducted = false;
    let lateReversalApplied = false;

    const findActiveLateTx = async () =>
      tx.get<{ id: number; amount: number }>(
        `SELECT pt.id, pt.amount
         FROM points_transactions pt
         WHERE pt.student_id = ?
           AND pt.attendance_date = ?
           AND pt.reference_id LIKE 'late_deduct:%'
           AND NOT EXISTS (
             SELECT 1 FROM points_transactions rev
             WHERE rev.reversed_transaction_id = pt.id
           )
         ORDER BY pt.id DESC
         LIMIT 1`,
        params.studentId,
        params.attendanceDate
      );

    const reverseActiveLateTx = async (targetLabelAr: string) => {
      const activeLate = await findActiveLateTx();
      if (!activeLate) return;
      const refundAmount = Math.abs(Number(activeLate.amount) || LATE_DEDUCTION_POINTS);
      const revRef = `late_reversal:${activeLate.id}:${Date.now()}`;
      const revReason = `معاملة عكسية لتصحيح التأخير بتاريخ ${params.attendanceDate} إلى (${targetLabelAr})${
        params.reason ? ` — ${params.reason}` : ''
      }`;
      await tx.run(
        `INSERT INTO points_transactions (
          student_id, category, amount, attendance_date, reference_id, reason,
          created_by_role, created_by_id, created_by_label, reversed_transaction_id, created_at
        ) VALUES (?, 'reversal', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params.studentId,
        refundAmount,
        params.attendanceDate,
        revRef,
        revReason,
        params.recordedByRole,
        params.recordedById ?? null,
        params.recordedByLabel,
        activeLate.id,
        now
      );
      lateReversalApplied = true;
    };

    if (params.status === 'absent') {
      await reverseActiveLateTx('غائب');

      const activeAbsence = await tx.get<{ id: number }>(
        `SELECT id FROM absence_deduction_transactions
         WHERE student_id = ? AND attendance_date = ? AND status = 'active'`,
        params.studentId,
        params.attendanceDate
      );

      if (activeAbsence) {
        alreadyDeducted = true;
      } else {
        const priorRow = await tx.get<{ c: number }>(
          `SELECT COUNT(*) as c FROM absence_deduction_transactions
           WHERE student_id = ? AND attendance_date = ?`,
          params.studentId,
          params.attendanceDate
        );
        const priorCount = Number(priorRow?.c || 0);

        const uniqueKey =
          priorCount === 0
            ? `${params.studentId}:${params.attendanceDate}`
            : `${params.studentId}:${params.attendanceDate}:v${priorCount + 1}`;
        const referenceId = `absence_deduct:${uniqueKey}`;
        const reasonText =
          params.reason && params.reason.trim().length > 0
            ? `خصم غياب مؤكد (${params.attendanceDate}) — ${params.reason}`
            : `خصم غياب مؤكد بتاريخ ${params.attendanceDate}`;

        const txInfo = await tx.run(
          `INSERT INTO points_transactions (
            student_id, category, amount, attendance_date, reference_id, reason,
            created_by_role, created_by_id, created_by_label, created_at
          ) VALUES (?, 'absence_deduction', ?, ?, ?, ?, ?, ?, ?, ?)`,
          params.studentId,
          deductionAmount,
          params.attendanceDate,
          referenceId,
          reasonText,
          params.recordedByRole,
          params.recordedById ?? null,
          params.recordedByLabel,
          now
        );

        const txId = Number(txInfo.lastInsertRowid);
        await tx.run(
          `INSERT INTO absence_deduction_transactions (
            student_id, attendance_date, transaction_id, unique_deduction_key,
            amount, status, recorded_by, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
          params.studentId,
          params.attendanceDate,
          txId,
          uniqueKey,
          absenceLedgerAmountInt,
          params.recordedByLabel,
          params.reason ?? null,
          now
        );

        deductionApplied = true;
      }
    } else {
      const activeAbsence = await tx.get<{ id: number; transaction_id: number; amount: number }>(
        `SELECT id, transaction_id, amount FROM absence_deduction_transactions
         WHERE student_id = ? AND attendance_date = ? AND status = 'active'`,
        params.studentId,
        params.attendanceDate
      );

      if (activeAbsence) {
        const reversalAmount = Math.abs(activeAbsence.amount);
        const statusAr =
          params.status === 'late'
            ? 'حاضر متأخر'
            : params.status === 'present'
            ? 'حاضر'
            : 'غياب بعذر مقبول';
        const reversalRef = `absence_reversal:${activeAbsence.id}:${Date.now()}`;
        const reversalReason = `معاملة عكسية لتصحيح الغياب بتاريخ ${params.attendanceDate} إلى (${statusAr})${
          params.reason ? ` — ${params.reason}` : ''
        }`;

        const revTx = await tx.run(
          `INSERT INTO points_transactions (
            student_id, category, amount, attendance_date, reference_id, reason,
            created_by_role, created_by_id, created_by_label, reversed_transaction_id, created_at
          ) VALUES (?, 'reversal', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params.studentId,
          reversalAmount,
          params.attendanceDate,
          reversalRef,
          reversalReason,
          params.recordedByRole,
          params.recordedById ?? null,
          params.recordedByLabel,
          activeAbsence.transaction_id,
          now
        );

        await tx.run(
          `UPDATE absence_deduction_transactions
           SET status = 'reversed', reversal_transaction_id = ?, reversed_at = ?
           WHERE id = ?`,
          Number(revTx.lastInsertRowid),
          now,
          activeAbsence.id
        );

        reversalApplied = true;
      }

      if (params.status === 'late') {
        const activeLate = await findActiveLateTx();
        if (activeLate) {
          alreadyLateDeducted = true;
        } else {
          const priorLateRow = await tx.get<{ c: number }>(
            `SELECT COUNT(*) as c FROM points_transactions
             WHERE student_id = ? AND attendance_date = ? AND reference_id LIKE 'late_deduct:%'`,
            params.studentId,
            params.attendanceDate
          );
          const priorLateCount = Number(priorLateRow?.c || 0);
          const lateRef =
            priorLateCount === 0
              ? `late_deduct:${params.studentId}:${params.attendanceDate}`
              : `late_deduct:${params.studentId}:${params.attendanceDate}:v${priorLateCount + 1}`;
          const lateReason =
            params.reason && params.reason.trim().length > 0
              ? `خصم تأخير (${params.attendanceDate}) — ${params.reason}`
              : `خصم تأخير عن الحصة (-10 نقاط) بتاريخ ${params.attendanceDate}`;

          await tx.run(
            `INSERT INTO points_transactions (
              student_id, category, amount, attendance_date, reference_id, reason,
              created_by_role, created_by_id, created_by_label, created_at
            ) VALUES (?, 'admin_adjustment', ?, ?, ?, ?, ?, ?, ?, ?)`,
            params.studentId,
            -LATE_DEDUCTION_POINTS,
            params.attendanceDate,
            lateRef,
            lateReason,
            params.recordedByRole,
            params.recordedById ?? null,
            params.recordedByLabel,
            now
          );
          lateDeductionApplied = true;
        }
      } else if (!keepExistingLate) {
        const targetLabelAr = params.status === 'present' ? 'حاضر' : 'غياب بعذر مقبول';
        await reverseActiveLateTx(targetLabelAr);
      }
    }

    return {
      status: dbStatus,
      isLate: isLateFlag === 1,
      wasAlreadyAbsent: existingAtt?.status === 'absent',
      absencePointsDeducted: Math.abs(deductionAmount),
      deductionApplied,
      alreadyDeducted,
      reversalApplied,
      lateDeductionApplied,
      alreadyLateDeducted,
      lateReversalApplied,
    };
  });

  await logAudit({
    actorType: params.recordedByRole,
    actorId: params.recordedById ?? null,
    actorLabel: params.recordedByLabel,
    action: `attendance_${params.status}`,
    targetType: 'student',
    targetId: params.studentId,
    details: `التاريخ: ${params.attendanceDate} | خصم غياب: ${result.deductionApplied ? 'نعم' : 'لا'} | خصم تأخير: ${
      result.lateDeductionApplied ? 'نعم' : 'لا'
    } | عكس: ${result.reversalApplied || result.lateReversalApplied ? 'نعم' : 'لا'}`,
    impersonationSessionId: params.impersonationSessionId ?? null,
  });

  if (result.deductionApplied) {
    await createNotification({
      userId: params.studentId,
      title: 'خصم غياب مؤكد (20 نقطة)',
      body: `تم تسجيل غياب بتاريخ ${params.attendanceDate} وخصم 20 نقطة من رصيدك.${
        params.reason ? ` السبب: ${params.reason}` : ''
      }`,
      type: 'warning',
    });
  } else if (result.reversalApplied) {
    await createNotification({
      userId: params.studentId,
      title: 'استرداد نقاط الغياب (20 نقطة)',
      body: `تم تصحيح حالة حضورك بتاريخ ${params.attendanceDate} وإضافة معاملة عكسية بقيمة +20 نقطة إلى رصيدك.`,
      type: 'success',
    });
  }

  if (result.lateDeductionApplied) {
    await createNotification({
      userId: params.studentId,
      title: 'خصم تأخير عن الحصة (10 نقاط)',
      body: `تم تسجيل تأخرك بتاريخ ${params.attendanceDate} وخصم 10 نقاط من رصيدك.`,
      type: 'warning',
    });
  } else if (result.lateReversalApplied && !result.deductionApplied) {
    await createNotification({
      userId: params.studentId,
      title: 'استرداد نقاط التأخير (10 نقاط)',
      body: `تم تصحيح حالة حضورك بتاريخ ${params.attendanceDate} وإضافة معاملة عكسية بقيمة +10 نقاط إلى رصيدك.`,
      type: 'success',
    });
  }

  if (
    params.status === 'absent' &&
    !params.isAuto &&
    !result.wasAlreadyAbsent &&
    params.attendanceDate === getAcademyDateString()
  ) {
    triggerInstantAbsenceWhatsappInBackground(params.studentId, params.attendanceDate);
  }

  try {
    await recomputeStudentStreak(params.studentId);
    await evaluateAndAwardStudentBadges(params.studentId);
    if (params.status === 'present') {
      const { recordPeerChallengeEvent } = await import('./peerChallenges.ts');
      await recordPeerChallengeEvent(params.studentId, 'attendance', params.attendanceDate);
    }
  } catch (err) {
    void logTechnical(
      'warn',
      'streak_badge_update',
      'تعذر تحديث شعلة الالتزام أو الأوسمة بعد الحضور',
      err instanceof Error ? err.message : String(err)
    ).catch(() => undefined);
  }

  return result;
}

export async function runAutoAbsenceJob(options?: {
  forceRun?: boolean;
  targetDate?: string;
  actorLabel?: string;
}): Promise<{
  executed: boolean;
  skippedReason?: string;
  date: string;
  checkedStudents: number;
  newAbsencesRecorded: number;
  alreadyMarkedOrPresent: number;
}> {
  const cairo = getCairoHourMinute();
  const targetDate = options?.targetDate || cairo.dateStr;
  const settings = await db.get<{ auto_absence_enabled: number; auto_absence_hour_cairo: number }>(
    `SELECT auto_absence_enabled, auto_absence_hour_cairo FROM platform_settings WHERE id = 1`
  );

  if (!options?.forceRun) {
    if (!settings?.auto_absence_enabled) {
      return {
        executed: false,
        skippedReason: 'الغياب التلقائي معطل في الإعدادات',
        date: targetDate,
        checkedStudents: 0,
        newAbsencesRecorded: 0,
        alreadyMarkedOrPresent: 0,
      };
    }
    const targetHour = settings.auto_absence_hour_cairo ?? 8;
    if (cairo.hour < targetHour) {
      const h12 = targetHour % 12 === 0 ? 12 : targetHour % 12;
      const period = targetHour >= 12 ? 'مساءً' : 'صباحاً';
      return {
        executed: false,
        skippedReason: `لم يحن موعد الفحص التلقائي (${h12}:00 ${period} بتوقيت القاهرة)`,
        date: targetDate,
        checkedStudents: 0,
        newAbsencesRecorded: 0,
        alreadyMarkedOrPresent: 0,
      };
    }
  }

  const dayStatus = await getAcademyDayStatus(targetDate);
  if (dayStatus.officialHolidayTitle) {
    return {
      executed: false,
      skippedReason: `عطلة رسمية: ${dayStatus.officialHolidayTitle}`,
      date: targetDate,
      checkedStudents: 0,
      newAbsencesRecorded: 0,
      alreadyMarkedOrPresent: 0,
    };
  }
  if (dayStatus.isWeeklyOffDay) {
    return {
      executed: false,
      skippedReason: `إجازة أسبوعية (${dayStatus.dayNameAr}) — لا يوجد تسميع اليوم`,
      date: targetDate,
      checkedStudents: 0,
      newAbsencesRecorded: 0,
      alreadyMarkedOrPresent: 0,
    };
  }

  const students = await db.all<{ id: number }>(
    `SELECT id FROM users
     WHERE role = 'student' AND status = 'active' AND must_attend = 1`
  );

  let newAbsencesRecorded = 0;
  let alreadyMarkedOrPresent = 0;

  for (const s of students) {
    const hasAttendance = await db.get(
      `SELECT id FROM attendance_records WHERE student_id = ? AND attendance_date = ?`,
      s.id,
      targetDate
    );

    const hasRecitation = await db.get(
      `SELECT id FROM memorization_records WHERE student_id = ? AND recorded_date = ?`,
      s.id,
      targetDate
    );

    if (hasAttendance || hasRecitation) {
      alreadyMarkedOrPresent++;
      continue;
    }

    const res = await markStudentAttendance({
      studentId: s.id,
      attendanceDate: targetDate,
      status: 'absent',
      reason: 'غياب تلقائي بعد الساعة 8:00 صباحاً بتوقيت القاهرة لعدم تسجيل حضور أو تسميع',
      recordedByRole: 'system',
      recordedById: null,
      recordedByLabel: options?.actorLabel || 'المجدول التلقائي (8:00 صباحاً بتوقيت القاهرة)',
      isAuto: true,
    });

    if (res.deductionApplied) {
      newAbsencesRecorded++;
    } else {
      alreadyMarkedOrPresent++;
    }
  }

  await logTechnical(
    'info',
    'auto_absence_scheduler',
    `تشغيل فحص الغياب التلقائي لتاريخ ${targetDate}`,
    `طلاب مفحوصون: ${students.length}، حالات غياب جديدة: ${newAbsencesRecorded}، معفى/مسجل مسبقاً: ${alreadyMarkedOrPresent}`
  );

  return {
    executed: true,
    date: targetDate,
    checkedStudents: students.length,
    newAbsencesRecorded,
    alreadyMarkedOrPresent,
  };
}

let schedulerStarted = false;
export function startCairoAbsenceScheduler(): void {
  // Auto-absence deduction is intentionally disabled: points are deducted only when Sheikh/Teacher marks absent.
  schedulerStarted = true;
}

