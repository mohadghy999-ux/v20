import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PeerChallengeEventItem, PeerChallengeItem, PeerChallengePayload } from '../types';

function formatCountdown(targetIso: string | null | undefined, nowMs: number): string {
  if (!targetIso) return '—';
  const diff = Math.max(0, Date.parse(targetIso) - nowMs);
  if (diff <= 0) return 'انتهى الوقت';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) {
    return `${days} يوم · ${hours} ساعة · ${mins} دقيقة`;
  }
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function AvatarBubble({
  name,
  avatarUrl,
  sizeClass = 'h-14 w-14 sm:h-16 sm:w-16',
  ringClass = 'ring-sky-300',
  bgClass = 'from-sky-500 to-blue-600',
}: {
  name: string;
  avatarUrl: string | null;
  sizeClass?: string;
  ringClass?: string;
  bgClass?: string;
}) {
  const initial = (name || 'ط').trim().charAt(0);
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeClass} rounded-full object-cover ring-4 ${ringClass} shadow-md`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} flex items-center justify-center rounded-full bg-gradient-to-br ${bgClass} text-white font-extrabold text-xl sm:text-2xl ring-4 ${ringClass} shadow-md`}
    >
      {initial}
    </div>
  );
}

const EVENT_LABELS: Record<PeerChallengeEventItem['eventType'], string> = {
  attendance: 'حضور اليوم (+2)',
  blue_listening: 'السماع الأزرق 🔵 (+2)',
  full_grade: 'درجة كاملة 30/30 (+3)',
};

interface PeerChallengeArenaProps {
  currentUserId: number;
  realtimeTick?: number;
  onChallengeChange?: () => void;
}

export const PeerChallengeArena: React.FC<PeerChallengeArenaProps> = ({
  currentUserId,
  realtimeTick = 0,
  onChallengeChange,
}) => {
  const [payload, setPayload] = useState<PeerChallengePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedOpponentId, setSelectedOpponentId] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [searchTerm, setSearchTerm] = useState('');

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<PeerChallengePayload>('/api/student/peer-challenges');
      setPayload(res);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات تحدي الصحاب.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, realtimeTick]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const filteredOpponents = useMemo(() => {
    const list = payload?.opponents || [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (o) =>
        o.fullName.toLowerCase().includes(q) ||
        (o.groupName || '').toLowerCase().includes(q)
    );
  }, [payload?.opponents, searchTerm]);

  const handleSendInvite = async () => {
    if (!selectedOpponentId) {
      setError('اختر زميلك أو أخاك أولاً لإرسال التحدي.');
      return;
    }
    setBusyAction(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        '/api/student/peer-challenges/invite',
        {
          method: 'POST',
          body: JSON.stringify({ opponentId: selectedOpponentId }),
        }
      );
      setSuccess(res.message);
      setSelectedOpponentId(null);
      await loadData();
      onChallengeChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب التحدي.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAccept = async (challengeId: number) => {
    setBusyAction(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/student/peer-challenges/${challengeId}/accept`,
        { method: 'POST' }
      );
      setSuccess(res.message);
      await loadData();
      onChallengeChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قبول التحدي.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDecline = async (challengeId: number) => {
    setBusyAction(true);
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/student/peer-challenges/${challengeId}/decline`,
        { method: 'POST' }
      );
      setSuccess(res.message);
      await loadData();
      onChallengeChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الاعتذار عن التحدي.');
    } finally {
      setBusyAction(false);
    }
  };

  if (loading && !payload) {
    return (
      <div className="rounded-3xl border border-slate-100 bg-white p-8 flex items-center justify-center gap-2 text-sm font-bold text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
        جاري تجهيز ساحة تحدي الصحاب والإخوة...
      </div>
    );
  }

  const dayInfo = payload?.dayInfo;
  const active = payload?.activeChallenge || null;
  const incoming = payload?.pendingIncoming || null;
  const outgoing = payload?.pendingOutgoing || null;
  const history = payload?.history || [];

  const renderArena = (ch: PeerChallengeItem) => {
    const isMeChallenger = ch.challengerId === currentUserId;
    const me = isMeChallenger ? ch.challenger : ch.opponent;
    const opp = isMeChallenger ? ch.opponent : ch.challenger;
    const myScore = isMeChallenger ? ch.challengerScore : ch.opponentScore;
    const oppScore = isMeChallenger ? ch.opponentScore : ch.challengerScore;
    const maxScore = Math.max(10, myScore, oppScore);
    const myPct = Math.min(100, Math.round((myScore / maxScore) * 100));
    const oppPct = Math.min(100, Math.round((oppScore / maxScore) * 100));
    const leading = myScore > oppScore ? 'me' : oppScore > myScore ? 'opp' : 'tie';

    return (
      <div className="rounded-3xl border-2 border-indigo-200/90 bg-gradient-to-br from-indigo-50/70 via-white to-emerald-50/60 p-4 sm:p-6 shadow-md space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm">
            <Swords className="h-4 w-4" />
            تحدي أسبوعي نشط الآن
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 border border-amber-200 px-3 py-1 text-xs font-extrabold text-amber-900 font-mono-num">
            <Clock className="h-3.5 w-3.5" />
            {formatCountdown(ch.endsAt, nowMs)}
          </div>
        </div>

        {/* Head-to-Head VS Cards */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-5">
          {/* Current Student */}
          <div className="flex flex-col items-center text-center gap-2 rounded-2xl bg-white/90 border border-sky-200 p-3 sm:p-4 shadow-xs">
            <div className="relative">
              <AvatarBubble
                name={me.fullName}
                avatarUrl={me.avatarUrl}
                ringClass={leading === 'me' ? 'ring-amber-400' : 'ring-sky-300'}
                bgClass="from-sky-500 to-blue-600"
              />
              {leading === 'me' && (
                <Crown className="absolute -top-3 -right-1 h-6 w-6 text-amber-500 fill-amber-400 animate-bounce-gentle drop-shadow-xs" />
              )}
            </div>
            <div className="font-extrabold text-xs sm:text-sm text-slate-900 line-clamp-2">
              {me.fullName}
            </div>
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-extrabold text-sky-800">
              أنت 🌟
            </span>
            <div className="font-mono-num text-2xl sm:text-3xl font-extrabold text-sky-700 leading-none mt-1">
              {myScore}
            </div>
            <span className="text-[10px] font-bold text-slate-400">نقطة تحدي</span>
          </div>

          {/* VS Badge */}
          <div className="flex flex-col items-center justify-center gap-1">
            <div className="flex h-11 w-11 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white font-display font-extrabold text-sm sm:text-lg shadow-lg ring-4 ring-white animate-pulse">
              VS
            </div>
            {leading === 'tie' && myScore > 0 && (
              <span className="text-[10px] font-extrabold text-amber-700 whitespace-nowrap">
                تعادل!
              </span>
            )}
          </div>

          {/* Opponent */}
          <div className="flex flex-col items-center text-center gap-2 rounded-2xl bg-white/90 border border-emerald-200 p-3 sm:p-4 shadow-xs">
            <div className="relative">
              <AvatarBubble
                name={opp.fullName}
                avatarUrl={opp.avatarUrl}
                ringClass={leading === 'opp' ? 'ring-amber-400' : 'ring-emerald-300'}
                bgClass="from-emerald-500 to-teal-600"
              />
              {leading === 'opp' && (
                <Crown className="absolute -top-3 -left-1 h-6 w-6 text-amber-500 fill-amber-400 animate-bounce-gentle drop-shadow-xs" />
              )}
            </div>
            <div className="font-extrabold text-xs sm:text-sm text-slate-900 line-clamp-2">
              {opp.fullName}
            </div>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
              منافسك
            </span>
            <div className="font-mono-num text-2xl sm:text-3xl font-extrabold text-emerald-700 leading-none mt-1">
              {oppScore}
            </div>
            <span className="text-[10px] font-bold text-slate-400">نقطة تحدي</span>
          </div>
        </div>

        {/* Dual Animated Progress Bars */}
        <div className="rounded-2xl bg-white border border-slate-200/80 p-4 space-y-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-sky-800 truncate">{me.fullName}</span>
              <span className="font-mono-num text-sky-700">{myScore} نقطة</span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-sky-100">
              <div
                className="h-full rounded-full bg-gradient-to-l from-sky-600 to-cyan-400 transition-all duration-700"
                style={{ width: `${Math.max(4, myPct)}%` }}
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-emerald-800 truncate">{opp.fullName}</span>
              <span className="font-mono-num text-emerald-700">{oppScore} نقطة</span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-emerald-100">
              <div
                className="h-full rounded-full bg-gradient-to-l from-emerald-600 to-teal-400 transition-all duration-700"
                style={{ width: `${Math.max(4, oppPct)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Scoring Events Feed */}
        {(payload?.activeEvents || []).length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-extrabold text-slate-700">آخر النقاط المسجّلة في التحدي:</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
              {(payload?.activeEvents || []).slice(0, 12).map((ev) => {
                const isMine = ev.studentId === currentUserId;
                return (
                  <div
                    key={ev.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
                      isMine
                        ? 'border-sky-200 bg-sky-50/70 text-sky-900'
                        : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    }`}
                  >
                    <span className="truncate">
                      {isMine ? 'أنت' : opp.fullName.split(' ')[0]} · {EVENT_LABELS[ev.eventType]}
                    </span>
                    <span className="font-mono-num text-[10px] opacity-75 shrink-0">{ev.eventDate}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      {dayInfo?.isSaturday ? (
        <div className="rounded-3xl border-2 border-emerald-300 bg-gradient-to-l from-emerald-500 via-teal-500 to-emerald-600 p-4 sm:p-5 text-white shadow-md">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-2xl">
              ⚔️
            </div>
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold leading-snug">
                باب التحديات مفتوح اليوم (السبت)! اختر زميلك وابدأ التحدي الأسبوعي الآن ⚔️
              </h2>
              <p className="text-xs text-emerald-50 font-medium">
                تحدٍّ واحد فقط أسبوعياً لكل طالب — ينتهي التحدي بنهاية الأسبوع بتوقيت مصر.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-3xl border-2 border-amber-200 bg-gradient-to-l from-amber-50 via-yellow-50 to-white p-4 sm:p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-2xl">
                ⏳
              </div>
              <div className="space-y-0.5">
                <h2 className="text-sm sm:text-base font-extrabold text-amber-950">
                  يُفتح باب إرسال وقبول تحدي الصحاب والإخوة يوم السبت القادم فقط إن شاء الله ⏳
                </h2>
                <p className="text-xs font-semibold text-amber-800">
                  {active
                    ? 'تحديك النشط مستمر طوال الأسبوع — اجمع النقاط بالحضور والسماع الأزرق والإتقان!'
                    : 'استعد لاختيار منافسك في تحدي الأسبوع القادم يوم السبت.'}
                </p>
              </div>
            </div>
            {!active && dayInfo?.nextSaturdayAtIso && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 px-3 py-1.5 text-xs font-extrabold text-amber-950 font-mono-num">
                <Clock className="h-3.5 w-3.5" />
                {formatCountdown(dayInfo.nextSaturdayAtIso, nowMs)}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Alerts */}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {success}
        </div>
      )}

      {/* Rule Reminder Card */}
      <div className="rounded-3xl border border-sky-200 bg-gradient-to-l from-sky-50 via-blue-50/60 to-white p-4 space-y-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="h-5 w-5 text-sky-600 shrink-0 mt-0.5" />
          <p className="text-xs sm:text-sm font-extrabold text-sky-950 leading-relaxed">
            مكافأة الانضباط: +10 نقاط إضافية لمن يحضر كل الأيام ويكمل السماع الأزرق 🔵 طوال الأسبوع!
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-extrabold">
          <div className="rounded-2xl bg-white border border-emerald-100 p-2 text-emerald-800">
            <div className="text-base font-mono-num text-emerald-600">+2</div>
            <div>حضور اليوم</div>
          </div>
          <div className="rounded-2xl bg-white border border-blue-100 p-2 text-blue-800">
            <div className="text-base font-mono-num text-blue-600">+2</div>
            <div>السماع الأزرق 🔵</div>
          </div>
          <div className="rounded-2xl bg-white border border-amber-100 p-2 text-amber-800">
            <div className="text-base font-mono-num text-amber-600">+3</div>
            <div>درجة كاملة 30/30</div>
          </div>
        </div>
      </div>

      {/* Prominent Incoming Invite Card */}
      {incoming && (
        <div className="rounded-3xl border-2 border-amber-400 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-5 shadow-md space-y-4 animate-pop-in">
          <div className="flex items-center gap-3">
            <AvatarBubble
              name={incoming.challenger.fullName}
              avatarUrl={incoming.challenger.avatarUrl}
              sizeClass="h-14 w-14"
              ringClass="ring-amber-300"
              bgClass="from-amber-500 to-orange-500"
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                <Sparkles className="h-3 w-3" />
                دعوة تحدي جديدة لك!
              </div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 mt-1">
                دعاك زميلك {incoming.challenger.fullName} لتحدي الالتزام والحفظ لمدة أسبوع!
              </h3>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busyAction || !dayInfo?.isSaturday}
              onClick={() => void handleAccept(incoming.id)}
              className="flex-1 min-w-[140px] min-h-[44px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 cursor-pointer"
            >
              <Swords className="h-4 w-4" />
              قبول التحدي ⚔️
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleDecline(incoming.id)}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-slate-200 bg-white px-4 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <XCircle className="h-4 w-4 text-rose-500" />
              اعتذار
            </button>
          </div>
        </div>
      )}

      {/* Outgoing Pending Invite */}
      {outgoing && (
        <div className="rounded-3xl border border-sky-200 bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <AvatarBubble
              name={outgoing.opponent.fullName}
              avatarUrl={outgoing.opponent.avatarUrl}
              sizeClass="h-12 w-12"
              ringClass="ring-sky-200"
            />
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-sky-700">بانتظار قبول التحدي...</div>
              <div className="text-sm font-extrabold text-slate-900 truncate">
                {outgoing.opponent.fullName}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleDecline(outgoing.id)}
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
          >
            إلغاء الطلب
          </button>
        </div>
      )}

      {/* Active Head-to-Head Arena */}
      {active && renderArena(active)}

      {/* Saturday-Only Opponent Picker */}
      {payload?.canSendInvite && (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-emerald-600" />
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                اختر زميلك أو أخاك للتحدي الأسبوعي
              </h3>
            </div>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث باسم الطالب..."
              className="w-full sm:w-52 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          {filteredOpponents.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 p-5 text-center text-xs font-bold text-slate-500">
              لا يوجد طلاب متاحون مطابقون لبحثك حالياً.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-0.5">
              {filteredOpponents.map((opp) => {
                const isSelected = selectedOpponentId === opp.id;
                return (
                  <button
                    key={opp.id}
                    type="button"
                    disabled={opp.busy}
                    onClick={() => setSelectedOpponentId(opp.id)}
                    className={`flex items-center gap-2.5 rounded-2xl border-2 p-3 text-right transition ${
                      opp.busy
                        ? 'border-slate-100 bg-slate-50 opacity-55 cursor-not-allowed'
                        : isSelected
                        ? 'border-emerald-500 bg-emerald-50 shadow-sm cursor-pointer'
                        : 'border-slate-200 bg-white hover:border-emerald-300 cursor-pointer'
                    }`}
                  >
                    <AvatarBubble
                      name={opp.fullName}
                      avatarUrl={opp.avatarUrl}
                      sizeClass="h-10 w-10"
                      ringClass={isSelected ? 'ring-emerald-400' : 'ring-slate-200'}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {opp.fullName}
                      </div>
                      <div className="text-[10px] font-semibold text-slate-500 truncate">
                        {opp.busy
                          ? 'في تحدٍّ بالفعل هذا الأسبوع'
                          : opp.groupName || 'طالب بالمنصة'}
                      </div>
                    </div>
                    {opp.currentStreak > 0 && !opp.busy && (
                      <span className="shrink-0 rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-700">
                        🔥{opp.currentStreak}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={busyAction || !selectedOpponentId}
            onClick={() => void handleSendInvite()}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 cursor-pointer"
          >
            {busyAction ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                جاري إرسال الدعوة...
              </>
            ) : (
              <>
                <Swords className="h-4 w-4" />
                إرسال طلب تحدي أسبوعي
              </>
            )}
          </button>
        </div>
      )}

      {/* Completed Challenges History */}
      {history.length > 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-500" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              سجل تحدياتك السابقة
            </h3>
          </div>
          <div className="space-y-2.5">
            {history.map((ch) => {
              const isMeChallenger = ch.challengerId === currentUserId;
              const myScore = isMeChallenger ? ch.challengerScore : ch.opponentScore;
              const oppScore = isMeChallenger ? ch.opponentScore : ch.challengerScore;
              const oppName = isMeChallenger ? ch.opponent.fullName : ch.challenger.fullName;
              const myPerfect = isMeChallenger
                ? ch.challengerPerfectBonus
                : ch.opponentPerfectBonus;
              const isTie = ch.winnerId === 'tie';
              const iWon = isTie || ch.winnerId === String(currentUserId);
              const totalBonus = (iWon ? 10 : 0) + (myPerfect ? 10 : 0);

              return (
                <div
                  key={ch.id}
                  className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 flex flex-wrap items-center gap-1.5">
                      <span>ضد {oppName}</span>
                      {iWon && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                          {isTie ? 'تعادل في القمة 🏆' : 'بطل التحدي الثنائي 🏆'}
                        </span>
                      )}
                      {myPerfect && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold text-blue-900">
                          انضباط كامل 🔵
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 font-mono-num">
                      النتيجة: {myScore} – {oppScore} · أسبوع {ch.weekKey}
                    </div>
                  </div>
                  {totalBonus > 0 && (
                    <span className="rounded-full bg-emerald-100 px-3 py-1 font-mono-num text-xs font-extrabold text-emerald-800">
                      +{totalBonus} نقطة
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
