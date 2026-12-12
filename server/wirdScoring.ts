export const DAILY_WIRD_POOL_POINTS = 30;

export type NormalizedWirdGrade = '10' | '9' | '8' | '7' | 'إعادة';

export interface ParsedWirdGrade {
  normalized: NormalizedWirdGrade;
  numericScore: number;
  isRepeat: boolean;
}

export interface EvaluatedWirdItem {
  wirdId: number;
  grade: NormalizedWirdGrade;
  numericScore: number;
  isRepeat: boolean;
  unitPointsRaw: number;
  unitPoints: number;
  rawPoints: number;
  points: number;
}

export interface EvaluatedWirdSession {
  totalWirdsInSession: number;
  unitPointsRaw: number;
  unitPoints: number;
  items: EvaluatedWirdItem[];
  totalRawPoints: number;
  totalPoints: number;
}

export function roundToOneDecimal(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 10) / 10;
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

export function formatPointsSigned(value: number): string {
  const rounded = roundToOneDecimal(value);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

export function normalizeWirdGrade(rawGrade: unknown): ParsedWirdGrade | null {
  if (rawGrade === null || rawGrade === undefined) return null;
  const str = String(rawGrade).trim();
  if (!str) return null;

  if (str === 'repeat' || str === 'إعادة' || str === 'اعادة' || str === '<7') {
    return {
      normalized: 'إعادة',
      numericScore: 0,
      isRepeat: true,
    };
  }

  const num = Number(str);
  if (!Number.isFinite(num)) return null;

  if (num === 10) return { normalized: '10', numericScore: 10, isRepeat: false };
  if (num === 9) return { normalized: '9', numericScore: 9, isRepeat: false };
  if (num === 8) return { normalized: '8', numericScore: 8, isRepeat: false };
  if (num === 7) return { normalized: '7', numericScore: 7, isRepeat: false };

  if (num >= 0 && num < 7) {
    return {
      normalized: 'إعادة',
      numericScore: Math.max(0, Math.trunc(num)),
      isRepeat: true,
    };
  }

  return null;
}

export function calculateWirdMultiplier(parsed: ParsedWirdGrade): number {
  if (parsed.isRepeat || parsed.numericScore < 7) return -1;
  if (parsed.numericScore === 10) return 1;
  if (parsed.numericScore === 9) return 2 / 3;
  if (parsed.numericScore === 8) return 1 / 3;
  if (parsed.numericScore === 7) return 0;
  return -1;
}

export function evaluateWirdSession(
  inputs: Array<{ wirdId: number; grade: unknown }>,
  totalWirdsInSession: number
): EvaluatedWirdSession {
  const n = Math.max(1, Math.trunc(totalWirdsInSession) || inputs.length || 1);
  const unitPointsRaw = DAILY_WIRD_POOL_POINTS / n;
  const unitPoints = roundToOneDecimal(unitPointsRaw);

  const items: EvaluatedWirdItem[] = [];
  let totalRawPoints = 0;

  for (const input of inputs) {
    const parsed = normalizeWirdGrade(input.grade);
    if (!parsed) {
      throw new Error('الدرجة غير صالحة. اختر: 10 أو 9 أو 8 أو 7 أو إعادة (أو أقل من 7).');
    }
    const mult = calculateWirdMultiplier(parsed);
    const rawPoints = unitPointsRaw * mult;
    const points = roundToOneDecimal(rawPoints);
    totalRawPoints += rawPoints;
    items.push({
      wirdId: input.wirdId,
      grade: parsed.normalized,
      numericScore: parsed.numericScore,
      isRepeat: parsed.isRepeat,
      unitPointsRaw,
      unitPoints,
      rawPoints,
      points,
    });
  }

  return {
    totalWirdsInSession: n,
    unitPointsRaw,
    unitPoints,
    items,
    totalRawPoints,
    totalPoints: roundToOneDecimal(totalRawPoints),
  };
}

export const WIRD_GRADING_DELAY_HOURS = 15;
export const WIRD_GRADING_DELAY_MS = WIRD_GRADING_DELAY_HOURS * 60 * 60 * 1000;

export function parseWirdTimestampMs(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

function getAcademyDateFromMs(ms: number): string {
  const shifted = new Date(ms - 3 * 3600 * 1000);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted);
  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function formatRemainingHoursMinutesAr(remainingMs: number): string {
  const clamped = Math.max(0, remainingMs);
  const totalMinutes = Math.ceil(clamped / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours} ساعة و ${minutes} دقيقة`;
  if (hours > 0) return `${hours} ساعة`;
  return `${Math.max(1, minutes)} دقيقة`;
}

export interface SessionWirdLike {
  id: number;
  status: string;
  target_date: string;
  parent_wird_id?: number | null;
  graded_at?: string | null;
  created_at?: string | null;
  session_wird_count?: number | null;
}

export function partitionStudentWirds<T extends SessionWirdLike>(
  wirds: T[],
  todayCairo: string,
  explicitlySelectedIds?: Set<number>,
  referenceNowMs?: number
): {
  currentSessionPending: T[];
  nextSessionPending: T[];
  sessionTotalWirds: number;
  unlockAtByWirdId: Record<number, number>;
} {
  const nowMs = referenceNowMs ?? Date.now();
  const wirdById = new Map(wirds.map((w) => [w.id, w]));

  const recentGradedEvents: Array<{ id: number; gradedMs: number; academyDate: string }> = [];
  for (const w of wirds) {
    if (w.status === 'graded') {
      const gradedMs = parseWirdTimestampMs(w.graded_at);
      if (gradedMs !== null) {
        recentGradedEvents.push({
          id: w.id,
          gradedMs,
          academyDate: getAcademyDateFromMs(gradedMs),
        });
      }
    }
  }

  const allPending = wirds.filter((w) => w.status === 'pending');
  const currentSessionPending: T[] = [];
  const nextSessionPending: T[] = [];
  const unlockAtByWirdId: Record<number, number> = {};

  for (const w of allPending) {
    const isExplicit = explicitlySelectedIds?.has(w.id) ?? false;
    const createdMs = parseWirdTimestampMs(w.created_at);
    let unlockAtMs: number | null = null;

    if (w.parent_wird_id) {
      const parent = wirdById.get(w.parent_wird_id);
      const anchorMs = createdMs ?? parseWirdTimestampMs(parent?.graded_at);
      if (anchorMs !== null) {
        unlockAtMs = anchorMs + WIRD_GRADING_DELAY_MS;
      } else if (parent?.status === 'graded' && parent.graded_at?.slice(0, 10) === todayCairo) {
        unlockAtMs = nowMs + WIRD_GRADING_DELAY_MS;
      }
    } else if (createdMs !== null) {
      const matchedAfterRecitation = recentGradedEvents.some(
        (g) =>
          g.gradedMs <= createdMs &&
          createdMs - g.gradedMs <= 12 * 3600 * 1000 &&
          w.target_date > g.academyDate
      );
      if (matchedAfterRecitation) {
        unlockAtMs = createdMs + WIRD_GRADING_DELAY_MS;
      }
    }

    const isLockedNextSession = unlockAtMs !== null && nowMs < unlockAtMs;

    if (!isExplicit && isLockedNextSession && unlockAtMs !== null) {
      nextSessionPending.push(w);
      unlockAtByWirdId[w.id] = unlockAtMs;
    } else {
      currentSessionPending.push(w);
    }
  }

  let lockedCount = 0;
  for (const w of currentSessionPending) {
    if (w.session_wird_count && w.session_wird_count > lockedCount) {
      lockedCount = w.session_wird_count;
    }
  }

  const sessionTotalWirds = Math.max(lockedCount, currentSessionPending.length);

  return {
    currentSessionPending,
    nextSessionPending,
    sessionTotalWirds,
    unlockAtByWirdId,
  };
}
