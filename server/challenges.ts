import crypto from 'node:crypto';
import { db, logAudit } from './db.ts';
import { createNotification, notifyRoles } from './pointsAndAttendance.ts';
import { broadcastCommunityEvent } from './realtime.ts';
import { triggerInstantWinnerWhatsappInBackground } from './whatsappBridge.ts';

export interface RewardChallengeRow {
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

export function parseRewardImages(row: {
  image_url?: string | null;
  images_json?: string | null;
}): string[] {
  const result: string[] = [];
  if (typeof row.images_json === 'string' && row.images_json.trim()) {
    try {
      const parsed = JSON.parse(row.images_json);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim() && !result.includes(item.trim())) {
            result.push(item.trim());
          }
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  }
  if (typeof row.image_url === 'string' && row.image_url.trim() && !result.includes(row.image_url.trim())) {
    result.unshift(row.image_url.trim());
  }
  return result.slice(0, 6);
}

export interface DrawnRewardResult {
  rewardId: number;
  rewardTitle: string;
  challengeId: number | null;
  winners: Array<{
    studentId: number;
    studentName: string;
    studentCode: string | null;
    groupName: string | null;
    chancesCount: number;
    totalPoolChances: number;
  }>;
}

export async function runWeightedRewardDraw(options: {
  rewardId?: number | null;
  challengeId?: number | null;
  drawnByLabel: string;
  forceRedraw?: boolean;
  notifyWinners?: boolean;
}): Promise<DrawnRewardResult[]> {
  const shouldNotify = options.notifyWinners !== false;
  let rewards: Array<{ id: number; challenge_id: number | null; title: string; stock: number }> = [];

  if (options.rewardId) {
    rewards = await db.all<{ id: number; challenge_id: number | null; title: string; stock: number }>(
      'SELECT id, challenge_id, title, stock FROM rewards WHERE id = ? AND is_active = 1',
      options.rewardId
    );
  } else if (options.challengeId) {
    rewards = await db.all<{ id: number; challenge_id: number | null; title: string; stock: number }>(
      'SELECT id, challenge_id, title, stock FROM rewards WHERE challenge_id = ? AND is_active = 1 ORDER BY id ASC',
      options.challengeId
    );
  } else {
    const activeChallenge = await db.get<{ id: number }>(
      `SELECT id FROM reward_challenges WHERE status = 'active' ORDER BY id DESC LIMIT 1`
    );
    if (activeChallenge) {
      rewards = await db.all<{ id: number; challenge_id: number | null; title: string; stock: number }>(
        'SELECT id, challenge_id, title, stock FROM rewards WHERE challenge_id = ? AND is_active = 1 ORDER BY id ASC',
        activeChallenge.id
      );
    } else {
      rewards = await db.all<{ id: number; challenge_id: number | null; title: string; stock: number }>(
        'SELECT id, challenge_id, title, stock FROM rewards WHERE is_active = 1 ORDER BY id ASC'
      );
    }
  }

  const drawnResults: DrawnRewardResult[] = [];

  for (const rw of rewards) {
    const existingWinners = await db.all<{ id: number }>(
      'SELECT id FROM reward_winners WHERE reward_id = ?',
      rw.id
    );
    if (existingWinners.length > 0 && !options.forceRedraw) {
      continue;
    }

    const entries = await db.all<{
      student_id: number;
      student_name: string;
      student_code: string | null;
      group_name: string | null;
      memorization_level: string | null;
    }>(
      `SELECT rr.student_id, u.full_name as student_name, u.student_code, g.name as group_name, u.memorization_level
       FROM reward_requests rr
       JOIN users u ON u.id = rr.student_id
       LEFT JOIN groups g ON g.id = u.group_id
       WHERE rr.reward_id = ? AND rr.status IN ('pending', 'approved')
       ORDER BY rr.created_at ASC, rr.id ASC`,
      rw.id
    );

    if (entries.length === 0) {
      continue;
    }

    const countsByStudent = new Map<
      number,
      { studentName: string; studentCode: string | null; groupName: string | null; count: number }
    >();
    for (const e of entries) {
      const prev = countsByStudent.get(e.student_id);
      if (prev) {
        prev.count += 1;
      } else {
        countsByStudent.set(e.student_id, {
          studentName: e.student_name,
          studentCode: e.student_code,
          groupName: e.group_name || e.memorization_level || null,
          count: 1,
        });
      }
    }

    const totalPool = entries.length;
    const winnersCount = Math.min(Math.max(1, Number(rw.stock) || 1), countsByStudent.size);
    let remainingPool = entries.map((e) => e.student_id);
    const chosenWinners: DrawnRewardResult['winners'] = [];

    for (let i = 0; i < winnersCount && remainingPool.length > 0; i++) {
      const pickIdx = crypto.randomInt(0, remainingPool.length);
      const winnerId = remainingPool[pickIdx];
      const meta = countsByStudent.get(winnerId);
      if (meta) {
        chosenWinners.push({
          studentId: winnerId,
          studentName: meta.studentName,
          studentCode: meta.studentCode,
          groupName: meta.groupName,
          chancesCount: meta.count,
          totalPoolChances: totalPool,
        });
      }
      remainingPool = remainingPool.filter((id) => id !== winnerId);
    }

    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      if (options.forceRedraw) {
        await tx.run('DELETE FROM reward_winners WHERE reward_id = ?', rw.id);
      }
      for (const w of chosenWinners) {
        await tx.run(
          `INSERT INTO reward_winners (
            reward_id, challenge_id, student_id, student_name, student_code, group_name, reward_title,
            chances_count, total_pool_chances, drawn_by, drawn_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (reward_id, student_id) DO UPDATE SET
            challenge_id = EXCLUDED.challenge_id,
            group_name = EXCLUDED.group_name,
            chances_count = EXCLUDED.chances_count,
            total_pool_chances = EXCLUDED.total_pool_chances,
            drawn_by = EXCLUDED.drawn_by,
            drawn_at = EXCLUDED.drawn_at`,
          rw.id,
          rw.challenge_id ?? null,
          w.studentId,
          w.studentName,
          w.studentCode,
          w.groupName,
          rw.title,
          w.chancesCount,
          w.totalPoolChances,
          options.drawnByLabel,
          now
        );
      }
    });

    if (shouldNotify) {
      for (const w of chosenWinners) {
        await createNotification({
          userId: w.studentId,
          targetRole: 'student',
          title: `🎉 مبارك! فزت بهدية: ${rw.title}`,
          body: `أسفر السحب العشوائي عن فوزك بهدية "${rw.title}" (${w.chancesCount} فرصة من أصل ${w.totalPoolChances}).`,
          type: 'success',
          link: 'rewards',
        }).catch(() => undefined);
        triggerInstantWinnerWhatsappInBackground(
          w.studentId,
          rw.title,
          `reward_win:${rw.challenge_id ?? 'single'}:${rw.id}:${w.studentId}`
        );
      }
    }

    drawnResults.push({
      rewardId: rw.id,
      rewardTitle: rw.title,
      challengeId: rw.challenge_id ?? null,
      winners: chosenWinners,
    });
  }

  return drawnResults;
}

let inFlightAutoDraw: Promise<boolean> | null = null;

export async function ensureExpiredChallengesDrawn(): Promise<boolean> {
  if (inFlightAutoDraw) {
    return inFlightAutoDraw;
  }

  inFlightAutoDraw = (async () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let changed = false;

    const activeChallenges = await db.all<RewardChallengeRow>(
      `SELECT * FROM reward_challenges WHERE status = 'active' AND ends_at IS NOT NULL ORDER BY id ASC`
    );

    for (const ch of activeChallenges) {
      const endMs = ch.ends_at ? Date.parse(ch.ends_at) : NaN;
      if (!Number.isFinite(endMs) || nowMs < endMs) continue;

      const drawn = await runWeightedRewardDraw({
        challengeId: ch.id,
        drawnByLabel: 'السحب العشوائي التلقائي عند انتهاء المدة',
        forceRedraw: false,
        notifyWinners: false,
      }).catch(() => []);

      await db.run(
        `UPDATE reward_challenges
         SET status = 'ended',
             drawn_at = COALESCE(drawn_at, ?),
             winners_published = COALESCE(winners_published, 0),
             updated_at = ?
         WHERE id = ? AND status = 'active'`,
        nowIso,
        nowIso,
        ch.id
      );

      if (drawn.length > 0) {
        const winnerSummary = drawn
          .map((d) => `${d.rewardTitle}: ${d.winners.map((w) => w.studentName).join('، ')}`)
          .join(' | ');
        await logAudit({
          actorType: 'system',
          actorLabel: 'نظام السحب التلقائي',
          action: 'challenge_auto_drawn',
          targetType: 'reward_challenge',
          targetId: ch.id,
          details: `انتهى "${ch.title}" وتم السحب العشوائي التلقائي (بانتظار نشر الفائزين): ${winnerSummary}`,
        }).catch(() => undefined);
      }

      await notifyRoles({
        roles: ['sheikh', 'team', 'student'],
        title: `انتهى تحدي: ${ch.title}`,
        body: 'انتهت مدة التحدي وتم إجراء السحب التلقائي. سيتم إعلان أسماء الفائزين قريباً!',
        type: 'info',
        link: 'rewards',
      }).catch(() => undefined);
      changed = true;
    }

    // Legacy fallback if rewards_challenge_end_at expired without an active challenge row
    const ps = await db.get<{ rewards_challenge_end_at: string | null }>(
      'SELECT rewards_challenge_end_at FROM platform_settings WHERE id = 1'
    );
    if (ps?.rewards_challenge_end_at && activeChallenges.length === 0) {
      const endMs = Date.parse(ps.rewards_challenge_end_at);
      if (Number.isFinite(endMs) && nowMs >= endMs) {
        const drawn = await runWeightedRewardDraw({
          drawnByLabel: 'السحب العشوائي التلقائي عند انتهاء المدة',
          forceRedraw: false,
          notifyWinners: false,
        }).catch(() => []);
        if (drawn.length > 0) {
          changed = true;
        }
      }
    }

    if (changed) {
      broadcastCommunityEvent('rewards:updated', { action: 'auto_drawn' });
      broadcastCommunityEvent('platform:data_changed', { reason: 'challenge_ended_auto_drawn' });
    }
    return changed;
  })().finally(() => {
    inFlightAutoDraw = null;
  });

  return inFlightAutoDraw;
}

export async function publishChallengeWinners(options: {
  challengeId: number;
  publishedByLabel: string;
}): Promise<{
  ok: boolean;
  challengeId: number;
  winnersCount: number;
  alreadyPublished: boolean;
}> {
  const ch = await db.get<RewardChallengeRow>(
    'SELECT * FROM reward_challenges WHERE id = ?',
    options.challengeId
  );
  if (!ch) {
    throw new Error('CHALLENGE_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  const wasAlreadyPublished = Number(ch.winners_published || 0) === 1;

  // Ensure random draw has been executed for every eligible reward in this challenge
  await runWeightedRewardDraw({
    challengeId: ch.id,
    drawnByLabel: `${options.publishedByLabel} (السحب التلقائي قبل النشر)`,
    forceRedraw: false,
    notifyWinners: false,
  });

  await db.run(
    `UPDATE reward_challenges
     SET status = 'ended',
         ends_at = CASE WHEN ends_at IS NULL OR ends_at > ? THEN ? ELSE ends_at END,
         drawn_at = COALESCE(drawn_at, ?),
         winners_published = 1,
         winners_published_at = COALESCE(winners_published_at, ?),
         winners_published_by = COALESCE(winners_published_by, ?),
         updated_at = ?
     WHERE id = ?`,
    nowIso,
    nowIso,
    nowIso,
    nowIso,
    options.publishedByLabel,
    nowIso,
    ch.id
  );

  const winners = await db.all<{
    student_id: number;
    reward_title: string;
    chances_count: number;
    total_pool_chances: number;
  }>(
    `SELECT student_id, reward_title, chances_count, total_pool_chances
     FROM reward_winners
     WHERE challenge_id = ?`,
    ch.id
  );

  if (!wasAlreadyPublished) {
    for (const w of winners) {
      await createNotification({
        userId: Number(w.student_id),
        targetRole: 'student',
        title: `🎉 مبارك! فزت بهدية: ${w.reward_title}`,
        body: `تم إعلان نتائج "${ch.title}"! أسفر السحب العشوائي عن فوزك بهدية "${w.reward_title}" (${w.chances_count} فرصة من أصل ${w.total_pool_chances}).`,
        type: 'success',
        link: 'rewards',
      }).catch(() => undefined);
      triggerInstantWinnerWhatsappInBackground(
        Number(w.student_id),
        `${w.reward_title} (${ch.title})`,
        `challenge_win:${ch.id}:${w.reward_title}:${w.student_id}`
      );
    }

    await notifyRoles({
      roles: ['sheikh', 'team', 'teacher', 'student'],
      title: `🏆 تم إعلان الفائزين في: ${ch.title}`,
      body: `ظهرت نتائج الفائزين الآن (${winners.length} فائز)! اضغط للاطلاع على قائمة الفائزين وتهنئتهم.`,
      type: 'success',
      link: 'rewards',
    }).catch(() => undefined);

    await logAudit({
      actorType: 'system',
      actorLabel: options.publishedByLabel,
      action: 'reward_challenge_winners_published',
      targetType: 'reward_challenge',
      targetId: ch.id,
      details: `نشر نتائج الفائزين في "${ch.title}" (${winners.length} فائز)`,
    }).catch(() => undefined);
  }

  broadcastCommunityEvent('rewards:updated', { action: 'winners_published', challengeId: ch.id });
  broadcastCommunityEvent('platform:data_changed', { reason: 'challenge_winners_published', challengeId: ch.id });

  return {
    ok: true,
    challengeId: ch.id,
    winnersCount: winners.length,
    alreadyPublished: wasAlreadyPublished,
  };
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
  winners_published: number;
  winners_published_at: string | null;
  winners_published_by: string | null;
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

export async function getPreviousChallengesPayload(
  currentStudentId: number | null = null,
  options?: { includeUnpublished?: boolean }
): Promise<PreviousChallengeSummary[]> {
  await ensureExpiredChallengesDrawn();

  const includeUnpublished = Boolean(options?.includeUnpublished);
  const whereClause = includeUnpublished
    ? `WHERE status = 'ended'`
    : `WHERE status = 'ended' AND COALESCE(winners_published, 0) = 1`;

  const [endedChallenges, allRewards, allWinners] = await Promise.all([
    db.all<RewardChallengeRow>(
      `SELECT * FROM reward_challenges
       ${whereClause}
       ORDER BY COALESCE(winners_published_at, drawn_at, ends_at, updated_at, created_at) DESC, id DESC`
    ),
    db.all<Record<string, unknown>>(
      `SELECT * FROM rewards WHERE is_active = 1 ORDER BY points_cost ASC, id ASC`
    ),
    db.all<{
      id: number;
      reward_id: number;
      challenge_id: number | null;
      student_id: number;
      student_name: string;
      student_code: string | null;
      group_name: string | null;
      live_group_name: string | null;
      live_level: string | null;
      reward_title: string;
      chances_count: number;
      total_pool_chances: number;
      drawn_by: string;
      drawn_at: string;
    }>(
      `SELECT rw.*, g.name as live_group_name, u.memorization_level as live_level
       FROM reward_winners rw
       LEFT JOIN users u ON u.id = rw.student_id
       LEFT JOIN groups g ON g.id = u.group_id
       ORDER BY rw.drawn_at DESC, rw.id ASC`
    ),
  ]);

  const winnersByRewardId = new Map<number, PreviousChallengeRewardWinner[]>();
  for (const w of allWinners) {
    const rid = Number(w.reward_id);
    const list = winnersByRewardId.get(rid) || [];
    list.push({
      studentId: Number(w.student_id),
      studentName: w.student_name,
      studentCode: w.student_code,
      groupName: w.group_name || w.live_group_name || w.live_level || 'طالب بالمنصة',
      chancesCount: Number(w.chances_count || 1),
      totalPoolChances: Number(w.total_pool_chances || 1),
      isSelf: currentStudentId !== null && Number(w.student_id) === currentStudentId,
      drawnBy: w.drawn_by,
      drawnAt: w.drawn_at,
    });
    winnersByRewardId.set(rid, list);
  }

  return endedChallenges.map((ch) => {
    const chRewards = allRewards.filter((r) => Number(r.challenge_id) === ch.id);
    const mappedRewards = chRewards.map((rw) => {
      const rid = Number(rw.id);
      const images = parseRewardImages({
        image_url: rw.image_url as string | null | undefined,
        images_json: rw.images_json as string | null | undefined,
      });
      const winners = winnersByRewardId.get(rid) || [];
      return {
        id: rid,
        title: String(rw.title || ''),
        description: String(rw.description || ''),
        image_url: images[0] || null,
        images,
        points_cost: Number(rw.points_cost || 0),
        stock: Number(rw.stock || 1),
        winners,
      };
    });
    const totalWinners = mappedRewards.reduce((sum, r) => sum + r.winners.length, 0);
    return {
      id: ch.id,
      title: ch.title,
      status: 'ended' as const,
      duration_days: ch.duration_days,
      duration_hours: ch.duration_hours,
      started_at: ch.started_at,
      ends_at: ch.ends_at,
      published_by: ch.published_by,
      published_at: ch.published_at,
      drawn_at: ch.drawn_at,
      winners_published: Number(ch.winners_published || 0),
      winners_published_at: ch.winners_published_at || null,
      winners_published_by: ch.winners_published_by || null,
      totalPrizes: mappedRewards.length,
      totalWinners,
      rewards: mappedRewards,
    };
  });
}
