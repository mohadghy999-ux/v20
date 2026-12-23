import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface ChangePasswordCardProps {
  onSuccess?: (message: string) => void;
  className?: string;
  requireCurrentPassword?: boolean;
}

export const ChangePasswordCard: React.FC<ChangePasswordCardProps> = ({
  onSuccess,
  className = '',
  requireCurrentPassword = true,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    if (requireCurrentPassword && !currentPassword) {
      setLocalError('يرجى إدخال كلمة المرور الحالية.');
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      setLocalError('كلمة المرور الجديدة يجب أن تكون بين 6 و128 حرفاً.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setLocalError('كلمة المرور الجديدة وتأكيدها غير متطابقتين.');
      return;
    }
    if (requireCurrentPassword && newPassword === currentPassword) {
      setLocalError('كلمة المرور الجديدة يجب أن تختلف عن كلمة المرور الحالية.');
      return;
    }

    setSaving(true);
    try {
      const payload = requireCurrentPassword
        ? { currentPassword, newPassword, confirmPassword }
        : { newPassword, confirmPassword };
      const res = await apiRequest<{ ok: boolean; message?: string }>('/api/account/password', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const msg = res.message || 'تم تغيير كلمة المرور بنجاح.';
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setLocalSuccess(msg);
      onSuccess?.(msg);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4 max-w-2xl ${className}`}
    >
      <div className="flex items-center gap-2.5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 shrink-0">
          <KeyRound className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-extrabold text-slate-900">تغيير كلمة المرور</h2>
          <p className="text-xs text-slate-500">
            {requireCurrentPassword
              ? 'أدخل كلمة المرور الحالية ثم اختر كلمة مرور جديدة (6 أحرف على الأقل).'
              : 'اختر كلمة مرور جديدة لحسابك مباشرة بدون الحاجة لكتابة كلمة المرور القديمة (6 أحرف على الأقل).'}
          </p>
        </div>
      </div>

      {localError && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{localError}</span>
        </div>
      )}

      {localSuccess && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{localSuccess}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {requireCurrentPassword && (
          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور الحالية</label>
            <div className="relative">
              <input
                type={showCurrent ? 'text' : 'password'}
                required
                dir="ltr"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 pl-10 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((prev) => !prev)}
                className="absolute inset-y-0 left-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label={showCurrent ? 'إخفاء كلمة المرور الحالية' : 'إظهار كلمة المرور الحالية'}
              >
                {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور الجديدة</label>
          <div className="relative">
            <input
              type={showNew ? 'text' : 'password'}
              required
              minLength={6}
              maxLength={128}
              dir="ltr"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="6 أحرف على الأقل"
              className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 pl-10 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowNew((prev) => !prev)}
              className="absolute inset-y-0 left-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label={showNew ? 'إخفاء كلمة المرور الجديدة' : 'إظهار كلمة المرور الجديدة'}
            >
              {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">تأكيد كلمة المرور الجديدة</label>
          <div className="relative">
            <input
              type={showConfirm ? 'text' : 'password'}
              required
              minLength={6}
              maxLength={128}
              dir="ltr"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="أعد إدخال كلمة المرور"
              className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 pl-10 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((prev) => !prev)}
              className="absolute inset-y-0 left-0 flex items-center px-3 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label={showConfirm ? 'إخفاء تأكيد كلمة المرور' : 'إظهار تأكيد كلمة المرور'}
            >
              {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="rounded-xl bg-amber-500 px-6 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-amber-600 disabled:opacity-50 cursor-pointer whitespace-nowrap"
      >
        {saving ? 'جاري تحديث كلمة المرور...' : 'تحديث كلمة المرور'}
      </button>
    </form>
  );
};
