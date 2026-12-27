import React, { useState } from 'react';
import { Award, CheckCircle2, Loader2, Send, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { BadgeKey } from '../types';

const JUZ_OPTIONS: Array<{ number: number; label: string }> = [
  { number: 1, label: 'الجزء الأول (آلم)' },
  { number: 2, label: 'الجزء الثاني (سيقول)' },
  { number: 3, label: 'الجزء الثالث (تلك الرسل)' },
  { number: 4, label: 'الجزء الرابع (لن تنالوا)' },
  { number: 5, label: 'الجزء الخامس (والمحصنات)' },
  { number: 6, label: 'الجزء السادس (لا يحب الله)' },
  { number: 7, label: 'الجزء السابع (وإذا سمعوا)' },
  { number: 8, label: 'الجزء الثامن (ولو أننا)' },
  { number: 9, label: 'الجزء التاسع (قال الملأ)' },
  { number: 10, label: 'الجزء العاشر (واعلموا)' },
  { number: 11, label: 'الجزء الحادي عشر (يعتذرون)' },
  { number: 12, label: 'الجزء الثاني عشر (وما من دابة)' },
  { number: 13, label: 'الجزء الثالث عشر (وما أبرئ)' },
  { number: 14, label: 'الجزء الرابع عشر (ربما)' },
  { number: 15, label: 'الجزء الخامس عشر (سبحان الذي)' },
  { number: 16, label: 'الجزء السادس عشر (قال ألم)' },
  { number: 17, label: 'الجزء السابع عشر (اقترب)' },
  { number: 18, label: 'الجزء الثامن عشر (قد أفلح)' },
  { number: 19, label: 'الجزء التاسع عشر (وقال الذين)' },
  { number: 20, label: 'الجزء العشرون (أمن خلق)' },
  { number: 21, label: 'الجزء الحادي والعشرون (اتل ما أوحي)' },
  { number: 22, label: 'الجزء الثاني والعشرون (ومن يقنت)' },
  { number: 23, label: 'الجزء الثالث والعشرون (وما لي)' },
  { number: 24, label: 'الجزء الرابع والعشرون (فمن أظلم)' },
  { number: 25, label: 'الجزء الخامس والعشرون (إليه يرد)' },
  { number: 26, label: 'الجزء السادس والعشرون (حم)' },
  { number: 27, label: 'الجزء السابع والعشرون (قال فما خطبكم)' },
  { number: 28, label: 'الجزء الثامن والعشرون (قد سمع)' },
  { number: 29, label: 'الجزء التاسع والعشرون (تبارك)' },
  { number: 30, label: 'الجزء الثلاثون (عمّ)' },
];

const MANUAL_BADGES: Array<{ key: BadgeKey; label: string; emoji: string }> = [
  { key: 'fajr_knight', label: 'وسام فارس الفجر', emoji: '🌅' },
  { key: 'master_reciter', label: 'وسام متقن التلاوة', emoji: '📖' },
  { key: 'wird_listener', label: 'وسام المواظب على الورد', emoji: '🎧' },
  { key: 'podium_star', label: 'وسام نجم القمة', emoji: '👑' },
  { key: 'juz_khatim', label: 'وسام خاتم الجزء / كتاب الله', emoji: '🌟' },
];

interface KhatmahCongratsModalProps {
  student: { id: number; full_name: string; unlocked_badge_keys?: string[] } | null;
  canAwardBadges?: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export const KhatmahCongratsModal: React.FC<KhatmahCongratsModalProps> = ({
  student,
  canAwardBadges = true,
  onClose,
  onSuccess,
}) => {
  const [congratsType, setCongratsType] = useState<'juz' | 'khatmah'>('juz');
  const [juzNumber, setJuzNumber] = useState(30);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [sending, setSending] = useState(false);
  const [awardingKey, setAwardingKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [localSuccess, setLocalSuccess] = useState('');

  if (!student) return null;

  const handleSendCongrats = async () => {
    setSending(true);
    setError('');
    setLocalSuccess('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/admin/students/${student.id}/send-khatmah-congrats`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: congratsType,
            juzNumber: congratsType === 'juz' ? juzNumber : null,
            allowDuplicate,
          }),
        }
      );
      setLocalSuccess(res.message);
      onSuccess(res.message);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذر إرسال التهنئة عبر واتساب.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleAwardBadge = async (key: BadgeKey) => {
    setAwardingKey(key);
    setError('');
    setLocalSuccess('');
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/admin/students/${student.id}/badges`,
        {
          method: 'POST',
          body: JSON.stringify({ badgeKey: key }),
        }
      );
      setLocalSuccess(res.message);
      onSuccess(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر منح الوسام.');
    } finally {
      setAwardingKey(null);
    }
  };

  const unlockedSet = new Set(student.unlocked_badge_keys || []);

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-white shadow-2xl border border-emerald-200 overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-l from-emerald-700 to-teal-600 px-5 py-4 text-white flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-300" />
              تهنئة ختم جزء / ختمة كاملة
            </h3>
            <p className="text-xs text-emerald-100 truncate mt-0.5">
              الطالب/ة: {student.full_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
              {error}
            </div>
          )}
          {localSuccess && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {localSuccess}
            </div>
          )}

          {/* WhatsApp Congrats Form */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCongratsType('juz')}
                className={`rounded-2xl border-2 px-3 py-3 text-xs font-extrabold transition cursor-pointer ${
                  congratsType === 'juz'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                📖 ختم جزء جديد
              </button>
              <button
                type="button"
                onClick={() => setCongratsType('khatmah')}
                className={`rounded-2xl border-2 px-3 py-3 text-xs font-extrabold transition cursor-pointer ${
                  congratsType === 'khatmah'
                    ? 'border-amber-500 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                👑 إتمام ختمة كاملة
              </button>
            </div>

            {congratsType === 'juz' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  اختر الجزء الذي أتمّ الطالب حفظه:
                </label>
                <select
                  value={juzNumber}
                  onChange={(e) => setJuzNumber(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold"
                >
                  {JUZ_OPTIONS.map((j) => (
                    <option key={j.number} value={j.number}>
                      {j.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={allowDuplicate}
                onChange={(e) => setAllowDuplicate(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              السماح بإعادة الإرسال حتى لو تم إرسالها سابقاً
            </label>

            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSendCongrats()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {sending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جاري الإرسال لولي الأمر والأم...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  إرسال تهنئة واتساب ومنح وسام الخاتم
                </>
              )}
            </button>
          </div>

          {/* Manual Badge Award Section */}
          {canAwardBadges && (
            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                <Award className="h-4 w-4 text-amber-500" />
                منح وسام تشجيعي للطالب يدوياً:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {MANUAL_BADGES.map((b) => {
                  const hasIt = unlockedSet.has(b.key);
                  return (
                    <button
                      key={b.key}
                      type="button"
                      disabled={hasIt || awardingKey === b.key}
                      onClick={() => void handleAwardBadge(b.key)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        hasIt
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 opacity-80 cursor-default'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50 cursor-pointer'
                      }`}
                    >
                      <span className="truncate">
                        {b.emoji} {b.label}
                      </span>
                      <span className="shrink-0 text-[10px]">
                        {awardingKey === b.key ? '...' : hasIt ? 'ممنوح ✓' : 'منح'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
