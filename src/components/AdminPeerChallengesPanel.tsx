import React, { useCallback, useEffect, useState } from 'react';
import { Crown, Loader2, Swords, Trophy } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { PeerChallengeItem } from '../types';

interface AdminPeerChallengesPanelProps {
  realtimeTick?: number;
}

export const AdminPeerChallengesPanel: React.FC<AdminPeerChallengesPanelProps> = ({
  realtimeTick = 0,
}) => {
  const [challenges, setChallenges] = useState<PeerChallengeItem[]>([]);
  const [isSaturday, setIsSaturday] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{
        dayInfo: { isSaturday: boolean };
        challenges: PeerChallengeItem[];
      }>('/api/admin/peer-challenges');
      setChallenges(res.challenges || []);
      setIsSaturday(Boolean(res.dayInfo?.isSaturday));
    } catch {
      // silent non-fatal panel load
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, realtimeTick]);

  const activeList = challenges.filter((c) => c.status === 'active');
  const pendingList = challenges.filter((c) => c.status === 'pending');

  return (
    <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/50 via-white to-emerald-50/40 p-4 sm:p-5 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Swords className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              تحديات الصحاب والإخوة الأسبوعية
            </h3>
            <p className="text-[11px] font-semibold text-slate-500">
              {isSaturday
                ? 'اليوم السبت: باب إرسال وقبول التحديات مفتوح للطلاب ⚔️'
                : 'متابعة التنافس المباشر لتشجيع الطلاب في حلقة الفجر'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-extrabold">
          <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-indigo-800">
            نشط: {activeList.length}
          </span>
          {pendingList.length > 0 && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">
              معلّق: {pendingList.length}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-4 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          جاري تحميل التحديات...
        </div>
      ) : activeList.length === 0 && pendingList.length === 0 ? (
        <div className="rounded-xl bg-white/80 border border-slate-100 p-4 text-center text-xs font-semibold text-slate-500">
          لا توجد تحديات نشطة حالياً. يُفتح باب تحديات الصحاب والإخوة كل يوم سبت بتوقيت مصر.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {[...activeList, ...pendingList].slice(0, 8).map((ch) => {
            const cScore = ch.challengerScore;
            const oScore = ch.opponentScore;
            const isActive = ch.status === 'active';
            return (
              <div
                key={ch.id}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold">
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      isActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {isActive ? 'مواجهة نشطة ⚔️' : 'بانتظار القبول'}
                  </span>
                  <span className="text-slate-400 font-mono-num">أسبوع {ch.weekKey}</span>
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs font-extrabold">
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="truncate text-slate-800 flex items-center gap-1">
                      {isActive && cScore > oScore && (
                        <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      )}
                      <span className="truncate">{ch.challenger.fullName}</span>
                    </span>
                    <span className="font-mono-num text-sky-700 shrink-0">{cScore}</span>
                  </div>
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-orange-700">
                    VS
                  </span>
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="font-mono-num text-emerald-700 shrink-0">{oScore}</span>
                    <span className="truncate text-slate-800 flex items-center gap-1">
                      <span className="truncate">{ch.opponent.fullName}</span>
                      {isActive && oScore > cScore && (
                        <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      )}
                    </span>
                  </div>
                </div>
                {ch.status === 'completed' && (
                  <div className="text-[11px] font-bold text-amber-800 flex items-center gap-1">
                    <Trophy className="h-3.5 w-3.5" />
                    مكتمل
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
