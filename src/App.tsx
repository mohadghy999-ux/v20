import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  apiRequest,
  clearStoredDeviceCredentials,
  loadStoredDeviceCredentials,
  saveStoredDeviceCredentials,
  setImpersonationId,
  setMaintenanceHandler,
  setMemoryToken,
  setUnauthorizedHandler,
} from './lib/api';
import type { AuthSession, AuthUser, BootstrapData, DeviceAccount } from './types';
import { useRealtime } from './hooks/useRealtime';
import { OfflineBanner } from './components/PWAInstallButton';

const AuthPortal = lazy(() =>
  import('./components/AuthPortal').then((m) => ({ default: m.AuthPortal }))
);
const StudentDashboard = lazy(() =>
  import('./components/StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const MaintenanceLockScreen = lazy(() =>
  import('./components/MaintenanceLockScreen').then((m) => ({ default: m.MaintenanceLockScreen }))
);
const PrivacyPolicyPage = lazy(() =>
  import('./components/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
);

const BOOTSTRAP_CACHE_KEY = 'dar_bootstrap_cache_v1';
const SESSION_HINT_KEY = 'dar_session_hint_v1';

function loadCachedBootstrap(): BootstrapData | null {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BootstrapData;
    return parsed && typeof parsed.academyName === 'string' && Array.isArray(parsed.groups) ? parsed : null;
  } catch {
    return null;
  }
}

function saveCachedBootstrap(data: BootstrapData): void {
  try {
    localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

function loadCachedSessionHint(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed && (parsed.kind === 'user' || parsed.kind === 'team') && parsed.role ? parsed : null;
  } catch {
    return null;
  }
}

function saveCachedSessionHint(session: AuthSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_HINT_KEY);
      return;
    }
    localStorage.setItem(
      SESSION_HINT_KEY,
      JSON.stringify({
        kind: session.kind,
        role: session.role,
        label: session.label,
        user: session.user,
        impersonation: session.impersonation ?? null,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function isInvalidDeviceError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 401 &&
    (err.code === 'INVALID_DEVICE_PROFILE' || err.message.includes('تعريف الجهاز'))
  );
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(() => loadCachedBootstrap());
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [session, setSession] = useState<AuthSession | null>(() => loadCachedSessionHint());
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [tokenVersion, setTokenVersion] = useState(0);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [deviceCreds, setDeviceCreds] = useState<{ deviceProfileId: string; deviceSecret: string } | null>(() =>
    loadStoredDeviceCredentials()
  );
  const [deviceAccounts, setDeviceAccounts] = useState<DeviceAccount[]>([]);
  const authEpochRef = useRef(0);
  const [pathname, setPathname] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalLink) {
      canonicalLink = document.createElement('link');
      canonicalLink.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalLink);
    }
    canonicalLink.setAttribute('href', canonicalUrl);

    let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    if (!ogUrlMeta) {
      ogUrlMeta = document.createElement('meta');
      ogUrlMeta.setAttribute('property', 'og:url');
      document.head.appendChild(ogUrlMeta);
    }
    ogUrlMeta.setAttribute('content', canonicalUrl);
  }, [pathname]);

  const navigateToPath = useCallback((targetPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setPathname(targetPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const isPrivacyPolicyRoute = pathname.replace(/\/+$/, '') === '/privacy-policy';

  const loadBootstrap = useCallback(async () => {
    setBootstrapError(null);
    try {
      const data = await apiRequest<BootstrapData>('/api/public/bootstrap');
      setBootstrap(data);
      saveCachedBootstrap(data);
    } catch (err) {
      setBootstrapError(
        err instanceof Error
          ? err.message
          : 'تعذر الاتصال بخادم المنصة. تأكد من تشغيل الخادم الخلفي وقاعدة البيانات.'
      );
    }
  }, []);

  const initDevicePromiseRef = useRef<Promise<{ deviceProfileId: string; deviceSecret: string }> | null>(null);

  const initDeviceProfile = useCallback(async () => {
    if (initDevicePromiseRef.current) {
      return initDevicePromiseRef.current;
    }

    const promise = (async () => {
      const stored = loadStoredDeviceCredentials();
      const isStandalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true;
      const platform = isStandalone ? 'pwa' : /mobile|android|iphone|ipad/i.test(navigator.userAgent) ? 'mobile' : 'desktop';

      const res = await apiRequest<{
        deviceProfileId: string;
        deviceSecret: string;
        accounts: DeviceAccount[];
      }>('/api/student-devices/init', {
        method: 'POST',
        body: JSON.stringify({
          deviceProfileId: stored?.deviceProfileId,
          deviceSecret: stored?.deviceSecret,
          deviceLabel: platform === 'pwa' ? 'تطبيق PWA' : platform === 'mobile' ? 'هاتف محمول' : 'حاسوب مكتبي',
          platform,
        }),
      });

      const creds = { deviceProfileId: res.deviceProfileId, deviceSecret: res.deviceSecret };
      saveStoredDeviceCredentials(creds);
      setDeviceCreds(creds);
      setDeviceAccounts(res.accounts || []);
      return creds;
    })().finally(() => {
      initDevicePromiseRef.current = null;
    });

    initDevicePromiseRef.current = promise;
    return promise;
  }, []);

  const [sessionRestored, setSessionRestored] = useState(() => Boolean(loadCachedSessionHint()));
  const [sessionVerified, setSessionVerified] = useState(false);

  const restoreSession = useCallback(async () => {
    const startEpoch = authEpochRef.current;
    try {
      const me = await apiRequest<AuthSession & { token?: string | null }>('/api/auth/me', {
        timeoutMs: typeof navigator !== 'undefined' && !navigator.onLine ? 1_200 : 8_000,
      });
      if (authEpochRef.current !== startEpoch) return;
      if (me.token) {
        setMemoryToken(me.token);
      }
      const verifiedSession: AuthSession = {
        kind: me.kind,
        role: me.role,
        label: me.label,
        user: me.user,
        impersonation: me.impersonation ?? null,
      };
      setSession(verifiedSession);
      saveCachedSessionHint(verifiedSession);
      if (me.impersonation?.sessionId) {
        setImpersonationId(me.impersonation.sessionId);
      }
      setTokenVersion((v) => v + 1);
    } catch (err) {
      if (authEpochRef.current !== startEpoch) return;
      if (err instanceof ApiError && err.status === 401) {
        setMemoryToken(null);
        setImpersonationId(null);
        setSession(null);
        saveCachedSessionHint(null);
      } else if (err instanceof ApiError && err.code === 'EPHEMERAL_STORAGE') {
        setMemoryToken(null);
        setImpersonationId(null);
        setSession(null);
        saveCachedSessionHint(null);
        setAuthNotice(err.message);
      }
    } finally {
      setSessionVerified(true);
      setSessionRestored(true);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      authEpochRef.current += 1;
      setSession(null);
      saveCachedSessionHint(null);
      setImpersonationId(null);
      setTokenVersion((v) => v + 1);
      setAuthNotice(msg || 'انتهت صلاحية الجلسة، يرجى إعادة تسجيل الدخول.');
    });
    setMaintenanceHandler(() => {
      loadBootstrap();
    });
    return () => {
      setUnauthorizedHandler(null);
      setMaintenanceHandler(null);
    };
  }, [loadBootstrap]);

  useEffect(() => {
    // Eagerly prefetch role UI bundles in parallel with API bootstrap so navigation renders in <1s
    void import('./components/AuthPortal').catch(() => undefined);
    void import('./components/StudentDashboard').catch(() => undefined);
    void import('./components/AdminDashboard').catch(() => undefined);

    loadBootstrap();
    initDeviceProfile().catch(() => undefined);
    restoreSession();
  }, [loadBootstrap, initDeviceProfile, restoreSession]);

  useEffect(() => {
    if (!bootstrap?.maintenanceMode || session?.role === 'team') return;
    const timer = window.setInterval(() => {
      loadBootstrap();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [bootstrap?.maintenanceMode, session?.role, loadBootstrap]);

  useEffect(() => {
    if (session) return;
    if (sessionRestored) {
      void initDeviceProfile().catch(() => undefined);
    }
    const syncOnFocus = () => {
      if (document.visibilityState === 'visible') {
        void initDeviceProfile().catch(() => undefined);
      }
    };
    window.addEventListener('focus', syncOnFocus);
    document.addEventListener('visibilitychange', syncOnFocus);
    return () => {
      window.removeEventListener('focus', syncOnFocus);
      document.removeEventListener('visibilitychange', syncOnFocus);
    };
  }, [session, sessionRestored, initDeviceProfile]);

  useRealtime(
    session ? (session.kind === 'team' ? 'team' : 'user') : null,
    tokenVersion,
    (evt) => {
      if (evt.type === 'platform:maintenance') {
        const payload = evt.payload as { maintenanceMode?: boolean } | undefined;
        if (typeof payload?.maintenanceMode === 'boolean') {
          setBootstrap((prev) => (prev ? { ...prev, maintenanceMode: payload.maintenanceMode! } : prev));
        }
        loadBootstrap();
        return;
      }
      if (evt.type === 'support:poll') {
        setRealtimeTick((t) => t + 1);
        return;
      }
      if (
        evt.type.startsWith('support:') ||
        evt.type.startsWith('community:') ||
        evt.type.startsWith('rewards:') ||
        evt.type === 'notification:new' ||
        evt.type === 'platform:data_changed'
      ) {
        setRealtimeTick((t) => t + 1);
      }
    }
  );

  const linkCurrentUserToDevice = useCallback(
    async (creds: { deviceProfileId: string; deviceSecret: string }) => {
      const sendLink = (activeCreds: { deviceProfileId: string; deviceSecret: string }) =>
        apiRequest<{ ok: boolean; accounts: DeviceAccount[] }>('/api/device-accounts/link-current', {
          method: 'POST',
          body: JSON.stringify({
            deviceProfileId: activeCreds.deviceProfileId,
            deviceSecret: activeCreds.deviceSecret,
          }),
        });

      try {
        const res = await sendLink(creds);
        if (res.accounts) {
          setDeviceAccounts(res.accounts);
        }
      } catch (err) {
        if (isInvalidDeviceError(err)) {
          try {
            clearStoredDeviceCredentials();
            const freshCreds = await initDeviceProfile();
            const retryRes = await sendLink(freshCreds);
            if (retryRes.accounts) {
              setDeviceAccounts(retryRes.accounts);
            }
          } catch {
            // Ignore background device linking failure
          }
        }
      }
    },
    [initDeviceProfile]
  );

  useEffect(() => {
    if (!sessionRestored || !sessionVerified || !deviceCreds) return;
    if (!session || session.impersonation) return;
    if (session.kind === 'user' && !session.user?.id) return;
    void linkCurrentUserToDevice(deviceCreds);
  }, [sessionRestored, sessionVerified, deviceCreds, session?.kind, session?.user?.id, session?.impersonation, linkCurrentUserToDevice]);

  const handleAuthenticated = async (token: string, nextSession: AuthSession) => {
    authEpochRef.current += 1;
    setAuthNotice(null);
    setMemoryToken(token);
    setImpersonationId(null);
    setSession(nextSession);
    setSessionVerified(true);
    saveCachedSessionHint(nextSession);
    setTokenVersion((v) => v + 1);
    try {
      const creds = await initDeviceProfile();
      await linkCurrentUserToDevice(creds);
    } catch {
      // Ignore background device linking failure so login completes cleanly
    }
  };

  const handleUpdateSessionUser = (updatedUser: AuthUser) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = prev.impersonation
        ? {
            ...prev,
            impersonation: {
              ...prev.impersonation,
              studentName: updatedUser.full_name,
            },
          }
        : {
            ...prev,
            label: updatedUser.full_name,
            user: updatedUser,
          };
      saveCachedSessionHint(next);
      return next;
    });
  };

  const handleSwitchDeviceAccount = async (targetStudentId: number) => {
    const creds = loadStoredDeviceCredentials() || deviceCreds || (await initDeviceProfile());
    const targetAccount = deviceAccounts.find((a) => a.id === targetStudentId);
    const isTeamTarget = targetStudentId === -1 || targetAccount?.role === 'team';

    let res: {
      token: string;
      role?: AuthSession['role'];
      label?: string;
      user: AuthSession['user'];
      accounts: DeviceAccount[];
    };
    try {
      res = await apiRequest('/api/student-devices/switch', {
        method: 'POST',
        body: JSON.stringify({
          deviceProfileId: creds.deviceProfileId,
          deviceSecret: creds.deviceSecret,
          targetStudentId,
          ...(isTeamTarget ? { targetRole: 'team' } : {}),
        }),
      });
    } catch (err) {
      if (isInvalidDeviceError(err)) {
        clearStoredDeviceCredentials();
        const freshCreds = await initDeviceProfile().catch(() => {
          setDeviceCreds(null);
          setDeviceAccounts([]);
          return null;
        });
        if (session && !session.impersonation && freshCreds) {
          await linkCurrentUserToDevice(freshCreds);
          throw new Error('تم تحديث ربط هذا الجهاز بالخادم. يمكنك إعادة إضافة الحساب من النموذج أدناه.');
        }
        setAuthNotice('تم تحديث ربط هذا الجهاز. يرجى تسجيل الدخول أدناه لإعادة حفظ الحساب تلقائياً.');
        return;
      }
      throw err;
    }

    setMemoryToken(res.token);
    setImpersonationId(null);
    setDeviceAccounts(res.accounts);
    authEpochRef.current += 1;
    if (res.role === 'team' || !res.user) {
      const next: AuthSession = {
        kind: 'team',
        role: 'team',
        label: res.label || 'فريق التطوير والدعم الفني',
        user: null,
      };
      setSession(next);
      setSessionVerified(true);
      saveCachedSessionHint(next);
    } else {
      const next: AuthSession = {
        kind: 'user',
        role: res.user.role,
        label: res.user.full_name,
        user: res.user,
      };
      setSession(next);
      setSessionVerified(true);
      saveCachedSessionHint(next);
    }
    setTokenVersion((v) => v + 1);
  };

  const handleAddDeviceAccount = async (
    username: string,
    password: string,
    role?: 'student' | 'teacher' | 'sheikh' | 'team'
  ) => {
    const creds = loadStoredDeviceCredentials() || deviceCreds || (await initDeviceProfile());
    const callAdd = (activeCreds: { deviceProfileId: string; deviceSecret: string }) =>
      apiRequest<{
        token: string;
        role?: AuthSession['role'];
        label?: string;
        user: AuthSession['user'];
        accounts: DeviceAccount[];
      }>('/api/student-devices/add-account', {
        method: 'POST',
        body: JSON.stringify({
          deviceProfileId: activeCreds.deviceProfileId,
          deviceSecret: activeCreds.deviceSecret,
          username,
          password,
          ...(role === 'team' ? { accessCode: password } : {}),
          ...(role ? { role } : {}),
        }),
      });

    let res: {
      token: string;
      role?: AuthSession['role'];
      label?: string;
      user: AuthSession['user'];
      accounts: DeviceAccount[];
    };
    try {
      res = await callAdd(creds);
    } catch (err) {
      if (isInvalidDeviceError(err)) {
        clearStoredDeviceCredentials();
        const freshCreds = await initDeviceProfile();
        res = await callAdd(freshCreds);
      } else {
        throw err;
      }
    }
    setMemoryToken(res.token);
    setImpersonationId(null);
    setDeviceAccounts(res.accounts);
    authEpochRef.current += 1;
    if (res.role === 'team' || !res.user) {
      const next: AuthSession = {
        kind: 'team',
        role: 'team',
        label: res.label || 'فريق التطوير والدعم الفني',
        user: null,
      };
      setSession(next);
      setSessionVerified(true);
      saveCachedSessionHint(next);
    } else {
      const next: AuthSession = {
        kind: 'user',
        role: res.user.role,
        label: res.user.full_name,
        user: res.user,
      };
      setSession(next);
      setSessionVerified(true);
      saveCachedSessionHint(next);
    }
    setTokenVersion((v) => v + 1);
  };

  const handleRemoveDeviceAccount = async (studentId: number) => {
    const creds = loadStoredDeviceCredentials() || deviceCreds;
    if (!creds) return;
    const isTeamTarget = studentId === -1;
    try {
      const res = await apiRequest<{ accounts: DeviceAccount[] }>('/api/student-devices/remove-account', {
        method: 'POST',
        body: JSON.stringify({
          deviceProfileId: creds.deviceProfileId,
          deviceSecret: creds.deviceSecret,
          studentId,
          ...(isTeamTarget ? { role: 'team' } : {}),
        }),
      });
      setDeviceAccounts(res.accounts);
    } catch (err) {
      if (isInvalidDeviceError(err)) {
        clearStoredDeviceCredentials();
        await initDeviceProfile().catch(() => {
          setDeviceCreds(null);
          setDeviceAccounts([]);
        });
      } else {
        throw err;
      }
    }
    if ((isTeamTarget && session?.kind === 'team') || (!isTeamTarget && session?.user?.id === studentId)) {
      await handleLogout();
    }
  };

  const handleStartImpersonation = async (studentId: number, reason: string) => {
    const res = await apiRequest<{
      impersonationSessionId: number;
      studentId: number;
      studentName: string;
    }>('/api/team/impersonate/start', {
      method: 'POST',
      body: JSON.stringify({ studentId, reason }),
    });
    setImpersonationId(res.impersonationSessionId);
    setSession((prev) =>
      prev
        ? {
            ...prev,
            impersonation: {
              sessionId: res.impersonationSessionId,
              studentId: res.studentId,
              studentName: res.studentName,
            },
          }
        : prev
    );
  };

  const handleEndImpersonation = async () => {
    if (session?.impersonation) {
      await apiRequest('/api/team/impersonate/end', {
        method: 'POST',
        body: JSON.stringify({ impersonationSessionId: session.impersonation.sessionId }),
      }).catch(() => undefined);
    }
    setImpersonationId(null);
    setSession((prev) => (prev ? { ...prev, impersonation: null } : prev));
  };

  const handleLogout = async () => {
    authEpochRef.current += 1;
    await Promise.allSettled([
      apiRequest('/api/auth/logout', { method: 'POST' }),
      initDeviceProfile(),
    ]);
    setMemoryToken(null);
    setImpersonationId(null);
    setSession(null);
    saveCachedSessionHint(null);
    try {
      for (const k of Object.keys(sessionStorage)) {
        if (k.startsWith('dar_std_dash_') || k.startsWith('dar_adm_ov_')) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage errors
    }
    setTokenVersion((v) => v + 1);
  };

  const handleExitToAccountPortal = async () => {
    await handleLogout();
    setAuthNotice('اختر نوع الحساب الذي تريد إضافته أو تسجيل الدخول إليه (طالب، معلم، شيخ، أو فريق العمل).');
  };

  if (isPrivacyPolicyRoute) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden">
        <Suspense
          fallback={
            <div className="min-h-screen w-full max-w-full overflow-x-hidden calm-ambient-bg flex items-center justify-center px-4 text-sm text-slate-600" dir="rtl">
              <span>جاري تحميل سياسة الخصوصية...</span>
            </div>
          }
        >
          <PrivacyPolicyPage
            academyName={bootstrap?.academyName}
            hasActiveSession={Boolean(session)}
            onNavigateHome={() => navigateToPath('/')}
          />
        </Suspense>
        <OfflineBanner />
      </div>
    );
  }

  if (!bootstrap || !sessionVerified) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-hidden calm-ambient-bg flex items-center justify-center px-4 text-sm text-slate-700" dir="rtl">
        {bootstrapError && !bootstrap ? (
          <div className="max-w-md w-full rounded-[28px] border border-rose-200 bg-white p-6 text-center shadow-sm space-y-3 animate-fade-slide-up">
            <p className="font-bold text-rose-700">تعذر تحميل بيانات المنصة</p>
            <p className="text-xs leading-6 text-slate-600">{bootstrapError}</p>
            <button
              type="button"
              onClick={() => {
                loadBootstrap();
                initDeviceProfile().catch(() => undefined);
              }}
              className="rounded-xl bg-[#00A8E8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0086BA] cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3.5">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-[#00A8E8] to-[#0086BA] flex items-center justify-center text-white font-extrabold text-xl shadow-[0_12px_24px_-6px_rgba(0,168,232,0.45)] animate-float-slow">
              ع
            </div>
            <span className="font-extrabold text-slate-800">منصة الشيخ عمارة السعدني رحمه الله</span>
            <div className="w-36 h-1.5 rounded-full bg-sky-100 overflow-hidden">
              <div className="h-full w-3/5 rounded-full bg-gradient-to-l from-[#00A8E8] to-[#38BDF8] el-progress-shimmer" />
            </div>
          </div>
        )}
      </div>
    );
  }

  const isLockedForCurrentUser = Boolean(bootstrap.maintenanceMode) && session?.role !== 'team';

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden">
      <Suspense
        fallback={
          <div className="min-h-screen w-full max-w-full overflow-x-hidden flex items-center justify-center bg-[#F7F8F6] px-4 text-sm text-slate-600" dir="rtl">
            <span>جاري تحميل الواجهة...</span>
          </div>
        }
      >
        {isLockedForCurrentUser ? (
          <MaintenanceLockScreen
            academyName={bootstrap.academyName}
            hasUserSession={Boolean(session)}
            onRefreshStatus={loadBootstrap}
            onLogout={session ? handleLogout : undefined}
            onTeamAuthenticated={handleAuthenticated}
          />
        ) : !session ? (
          <AuthPortal
            bootstrap={bootstrap}
            deviceAccounts={deviceAccounts}
            deviceCreds={deviceCreds}
            authNotice={authNotice}
            onClearAuthNotice={() => setAuthNotice(null)}
            onAuthenticated={handleAuthenticated}
            onQuickSwitchDeviceAccount={handleSwitchDeviceAccount}
            onRefreshDeviceAccounts={initDeviceProfile}
            onRemoveDeviceAccount={handleRemoveDeviceAccount}
            onRefreshBootstrap={loadBootstrap}
            onOpenPrivacyPolicy={() => navigateToPath('/privacy-policy')}
          />
        ) : session.role === 'student' || session.impersonation ? (
          <StudentDashboard
            session={session}
            deviceAccounts={deviceAccounts}
            deviceCreds={deviceCreds}
            groups={bootstrap.groups}
            realtimeTick={realtimeTick}
            onSwitchAccount={handleSwitchDeviceAccount}
            onAddDeviceAccount={handleAddDeviceAccount}
            onRemoveDeviceAccount={handleRemoveDeviceAccount}
            onUpdateUser={handleUpdateSessionUser}
            onEndImpersonation={session.impersonation ? handleEndImpersonation : undefined}
            onExitToAccountPortal={handleExitToAccountPortal}
            onLogout={handleLogout}
          />
        ) : (
          <AdminDashboard
            session={session}
            deviceAccounts={deviceAccounts}
            realtimeTick={realtimeTick}
            persistentDbConfigured={bootstrap.persistentDbConfigured}
            onRefreshBootstrap={loadBootstrap}
            onUpdateUser={handleUpdateSessionUser}
            onSwitchAccount={handleSwitchDeviceAccount}
            onAddDeviceAccount={handleAddDeviceAccount}
            onRemoveDeviceAccount={handleRemoveDeviceAccount}
            onStartImpersonation={handleStartImpersonation}
            onExitToAccountPortal={handleExitToAccountPortal}
            onLogout={handleLogout}
          />
        )}
      </Suspense>
      <OfflineBanner />
    </div>
  );
}
