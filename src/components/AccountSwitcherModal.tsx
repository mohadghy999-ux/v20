import React, { useState } from 'react';
import { ArrowLeftRight, KeyRound, Plus, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';
import type { DeviceAccount } from '../types';

type SwitcherRole = 'student' | 'teacher' | 'sheikh' | 'team';

interface AccountSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  deviceAccounts: DeviceAccount[];
  currentUserId?: number | null;
  onSwitchAccount: (targetUserId: number) => Promise<void>;
  onAddDeviceAccount: (username: string, password: string, role?: SwitcherRole) => Promise<void>;
  onRemoveDeviceAccount: (targetUserId: number) => Promise<void>;
  onExitToAccountPortal?: () => Promise<void>;
}

const MAX_DEVICE_ACCOUNTS = 5;

const ROLE_LABELS: Record<SwitcherRole, { label: string; className: string }> = {
  student: { label: 'طالب', className: 'bg-sky-50 text-sky-800 border-sky-200' },
  teacher: { label: 'معلم', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  sheikh: { label: 'الشيخ المالك', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  team: { label: 'فريق العمل', className: 'bg-violet-50 text-violet-800 border-violet-200' },
};

export const AccountSwitcherModal: React.FC<AccountSwitcherModalProps> = ({
  open,
  onClose,
  deviceAccounts,
  currentUserId,
  onSwitchAccount,
  onAddDeviceAccount,
  onRemoveDeviceAccount,
  onExitToAccountPortal,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [addRole, setAddRole] = useState<SwitcherRole>('student');
  const [addUsername, setAddUsername] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  if (!open) return null;

  const handleSelectSwitch = async (userId: number) => {
    setSwitchError(null);
    setSwitching(true);
    try {
      await onSwitchAccount(userId);
      onClose();
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'تعذر تبديل الحساب.');
    } finally {
      setSwitching(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSwitchError(null);
    setSwitching(true);
    try {
      await onAddDeviceAccount(addRole === 'team' ? '' : addUsername, addPassword, addRole);
      setAddUsername('');
      setAddPassword('');
      setShowAddForm(false);
      onClose();
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'تعذر إضافة الحساب.');
    } finally {
      setSwitching(false);
    }
  };

  const handleRemove = async (userId: number) => {
    setSwitchError(null);
    setSwitching(true);
    try {
      await onRemoveDeviceAccount(userId);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'تعذر إزالة الحساب.');
    } finally {
      setSwitching(false);
    }
  };

  const isLimitReached = deviceAccounts.length >= MAX_DEVICE_ACCOUNTS;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4" dir="rtl">
      <div className="animate-pop-in w-[92vw] sm:w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <ArrowLeftRight className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">تبديل الحسابات على هذا الجهاز</h3>
              <p className="text-[11px] sm:text-xs text-slate-500">
                الحسابات المحفوظة ({deviceAccounts.length} / {MAX_DEVICE_ACCOUNTS}) — يمكنك حفظ حتى 5 حسابات والتبديل بينها فوراً دون حذف الحسابات السابقة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {switchError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            {switchError}
          </div>
        )}

        <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
          {deviceAccounts.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 p-4 text-center text-xs text-slate-500">
              لا توجد حسابات إضافية محفوظة بعد. أضف حساباً أدناه وسيبقى محفوظاً للتبديل السريع.
            </div>
          ) : (
            deviceAccounts.map((acc) => {
              const isCurrent = acc.id === currentUserId;
              const roleMeta = ROLE_LABELS[acc.role || 'student'] || ROLE_LABELS.student;
              return (
                <div
                  key={`${acc.role}-${acc.id}`}
                  className={`flex items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                    isCurrent
                      ? 'border-emerald-600 bg-emerald-50/50'
                      : 'border-slate-200 bg-white hover:border-[#00A8E8]'
                  }`}
                >
                  <button
                    type="button"
                    disabled={switching || isCurrent}
                    onClick={() => handleSelectSwitch(acc.id)}
                    className="flex-1 text-right min-w-0 cursor-pointer disabled:cursor-default"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {acc.role === 'team' && <ShieldCheck className="h-4 w-4 text-violet-700 shrink-0" />}
                      <span className="text-sm font-extrabold text-slate-900 truncate">{acc.full_name}</span>
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${roleMeta.className}`}>
                        {roleMeta.label}
                      </span>
                      {isCurrent && (
                        <span className="rounded-md bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                          الحساب النشط
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      {acc.role === 'team' ? (
                        <span>{acc.group_name || 'لوحة الإدارة والدعم الفني'}</span>
                      ) : (
                        <>
                          <span className="font-mono-num" dir="ltr">
                            {acc.username || acc.phone || acc.student_code}
                          </span>
                          {acc.student_code && (
                            <span className="font-mono-num" dir="ltr">
                              · {acc.student_code}
                            </span>
                          )}
                          {acc.group_name && <span>· {acc.group_name}</span>}
                        </>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={switching}
                    title="إزالة من قائمة التبديل السريع على هذا الجهاز فقط"
                    onClick={() => handleRemove(acc.id)}
                    className="shrink-0 rounded-xl p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {!showAddForm ? (
          <div className="pt-2 space-y-2 border-t border-slate-100">
            <button
              type="button"
              disabled={isLimitReached}
              onClick={() => {
                setSwitchError(null);
                setShowAddForm(true);
              }}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 px-4 text-xs sm:text-sm font-bold shadow-xs transition ${
                isLimitReached
                  ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'bg-[#00A8E8] text-white hover:bg-[#0094CD] cursor-pointer'
              }`}
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="text-center">
                {isLimitReached
                  ? 'تم الوصول للحد الأقصى (5 حسابات) — أزل حساباً لإضافة غيره'
                  : 'إضافة حساب حالي إلى هذا الجهاز'}
              </span>
            </button>

            {onExitToAccountPortal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  void onExitToAccountPortal();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 py-2.5 px-4 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
                إنشاء حساب طالب جديد عبر بوابة التسجيل (مع حفظ الحسابات)
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleAddSubmit} className="space-y-3 border-t border-slate-100 pt-3">
            <div className="text-xs font-extrabold text-slate-800">
              إضافة حساب على نفس الجهاز (لن يتم حذف أي حساب قديم)
            </div>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'student', label: 'طالب' },
                  { id: 'teacher', label: 'معلم' },
                  { id: 'sheikh', label: 'الشيخ' },
                  { id: 'team', label: 'فريق العمل' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSwitchError(null);
                    setAddPassword('');
                    setAddRole(r.id);
                  }}
                  className={`rounded-lg py-1.5 px-1 text-[11px] font-bold cursor-pointer whitespace-nowrap transition ${
                    addRole === r.id ? 'bg-white text-[#0096D6] shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {addRole === 'team' ? (
              <>
                <div className="rounded-xl border border-violet-100 bg-violet-50/60 px-3 py-2 text-[11px] leading-relaxed text-violet-950">
                  أدخل رمز دخول فريق العمل لربطه بهذا الجهاز والتبديل الفوري بينه وبين حساب الطالب.
                </div>
                <div className="relative">
                  <KeyRound className="absolute right-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    dir="ltr"
                    placeholder="رمز دخول فريق العمل"
                    value={addPassword}
                    onChange={(e) => setAddPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] pr-10 pl-3.5 py-2.5 text-sm font-mono-num focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                  />
                </div>
              </>
            ) : (
              <>
                <input
                  type="text"
                  required
                  dir="auto"
                  placeholder={
                    addRole === 'sheikh'
                      ? 'رقم هاتف الشيخ أو الاسم الكامل'
                      : 'الاسم الكامل أو اسم المستخدم أو رقم الهاتف'
                  }
                  value={addUsername}
                  onChange={(e) => setAddUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                />
                <input
                  type="password"
                  required
                  placeholder="كلمة المرور"
                  value={addPassword}
                  onChange={(e) => setAddPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                />
              </>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={switching}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {switching ? 'جاري الربط...' : 'إضافة وحفظ الحسابات'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
