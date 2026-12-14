import { useCallback, useEffect, useRef, useState } from 'react';
import Pusher from 'pusher-js';
import type { Channel } from 'pusher-js';
import { apiRequest } from '../lib/api';

export type LiveCastRole = 'master' | 'viewer';
export type LiveCastStatus = 'idle' | 'connecting' | 'connected' | 'error';
export type LiveCastTransport = 'pusher' | 'ws' | 'http' | null;

export interface LiveSyncEventPayload {
  senderId: string;
  accountScope?: string;
  activeTab: string;
  scrollRatio: number;
  dataVersion: number;
  updatedData?: Record<string, unknown> | null;
  actorRole?: string;
  updatedAt?: string;
}

interface LiveSyncConfigResponse {
  configured: boolean;
  key: string | null;
  cluster: string;
  channelName: string;
  accountScope: string;
}

interface UseLiveCastOptions {
  accountKey: string;
  activeTab: string;
  dataVersion: number;
  updatedData?: Record<string, unknown> | null;
  onRemoteTab: (tab: string) => void;
  onRemoteDataUpdate?: (updatedData: Record<string, unknown> | null, dataVersion: number) => void;
}

const THROTTLE_MS = 150;
const HTTP_FALLBACK_POLL_MS = 450;

function generateSenderId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getCurrentScrollRatio(): number {
  const doc = document.documentElement;
  const scrollHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
  const maxScroll = Math.max(0, scrollHeight - window.innerHeight);
  if (maxScroll <= 1) return 0;
  const current = Math.max(window.scrollY || 0, doc.scrollTop || 0, document.body?.scrollTop || 0);
  return Math.round(Math.min(1, Math.max(0, current / maxScroll)) * 10_000) / 10_000;
}

function formatPusherErrorDetail(err: unknown): string {
  if (!err || typeof err !== 'object') return 'تعذر الاتصال بخادم Pusher.';
  const e = err as {
    error?: { data?: { code?: number; message?: string }; message?: string };
    data?: { code?: number; message?: string };
    message?: string;
  };
  const code = e.error?.data?.code ?? e.data?.code;
  const msg = e.error?.data?.message || e.data?.message || e.error?.message || e.message;
  if (code && msg) return `Pusher (${code}): ${msg}`;
  if (msg) return `Pusher: ${msg}`;
  return 'تعذر الاتصال بخادم Pusher — تم التبديل للمزامنة التلقائية عبر الخادم.';
}

export function useLiveCast({
  accountKey,
  activeTab,
  dataVersion,
  updatedData = null,
  onRemoteTab,
  onRemoteDataUpdate,
}: UseLiveCastOptions) {
  const prefStorageKey = `dar_live_cast_pref_v1_${accountKey}`;

  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      const raw = sessionStorage.getItem(prefStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { enabled?: boolean };
        return Boolean(parsed.enabled);
      }
    } catch {
      // Ignore storage errors
    }
    return false;
  });

  const [role, setRole] = useState<LiveCastRole>(() => {
    try {
      const raw = sessionStorage.getItem(prefStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { role?: LiveCastRole };
        if (parsed.role === 'master' || parsed.role === 'viewer') {
          return parsed.role;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return 'master';
  });

  const [status, setStatus] = useState<LiveCastStatus>('idle');
  const [transport, setTransport] = useState<LiveCastTransport>(null);
  const [pusherConfigured, setPusherConfigured] = useState<boolean | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const senderIdRef = useRef<string>(generateSenderId());
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const dataVersionRef = useRef(dataVersion);
  dataVersionRef.current = dataVersion;
  const updatedDataRef = useRef(updatedData);
  updatedDataRef.current = updatedData;
  const onRemoteTabRef = useRef(onRemoteTab);
  onRemoteTabRef.current = onRemoteTab;
  const onRemoteDataUpdateRef = useRef(onRemoteDataUpdate);
  onRemoteDataUpdateRef.current = onRemoteDataUpdate;

  // Persist role/enabled preference per account within browser session
  useEffect(() => {
    try {
      sessionStorage.setItem(prefStorageKey, JSON.stringify({ enabled, role }));
    } catch {
      // Ignore storage errors
    }
  }, [prefStorageKey, enabled, role]);

  // Master: throttled 150ms emitter to POST /api/live-sync (+ BroadcastChannel for same-browser tabs)
  const lastEmitAtRef = useRef<number>(0);
  const trailingTimerRef = useRef<number | null>(null);
  const emitInFlightRef = useRef<boolean>(false);
  const queuedAfterFlightRef = useRef<boolean>(false);

  const sendSyncSnapshot = useCallback(async () => {
    if (emitInFlightRef.current) {
      queuedAfterFlightRef.current = true;
      return;
    }
    emitInFlightRef.current = true;
    lastEmitAtRef.current = Date.now();
    const snapshotPayload = {
      senderId: senderIdRef.current,
      activeTab: activeTabRef.current,
      scrollRatio: getCurrentScrollRatio(),
      dataVersion: dataVersionRef.current,
      updatedData: updatedDataRef.current,
    };

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel(`dar_live_cast_v1_${accountKey}`);
        bc.postMessage({
          ...snapshotPayload,
          accountScope: accountKey,
          updatedAt: new Date().toISOString(),
        });
        bc.close();
      }
    } catch {
      // Ignore BroadcastChannel restriction
    }

    try {
      const res = await apiRequest<{
        ok: boolean;
        pusherDelivered?: boolean;
        pusherError?: string | null;
        event?: LiveSyncEventPayload;
      }>('/api/live-sync', {
        method: 'POST',
        body: JSON.stringify(snapshotPayload),
      });
      setStatus('connected');
      setTransport(res.pusherDelivered ? 'pusher' : 'http');
      setErrorMsg(res.pusherError ? `تنبيه Pusher (${res.pusherError}) — البث مستمر عبر الخادم` : null);
      setLastSyncAt(res.event?.updatedAt || new Date().toISOString());
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال المزامنة المباشرة.');
    } finally {
      emitInFlightRef.current = false;
      if (queuedAfterFlightRef.current) {
        queuedAfterFlightRef.current = false;
        window.setTimeout(() => {
          void sendSyncSnapshot();
        }, THROTTLE_MS);
      }
    }
  }, [accountKey]);

  const scheduleThrottledSync = useCallback(() => {
    const now = Date.now();
    const elapsed = now - lastEmitAtRef.current;
    if (elapsed >= THROTTLE_MS) {
      if (trailingTimerRef.current !== null) {
        window.clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
      void sendSyncSnapshot();
    } else if (trailingTimerRef.current === null) {
      trailingTimerRef.current = window.setTimeout(() => {
        trailingTimerRef.current = null;
        void sendSyncSnapshot();
      }, THROTTLE_MS - elapsed);
    }
  }, [sendSyncSnapshot]);

  // Master lifecycle: track scroll, resize, tab switches, and data changes
  useEffect(() => {
    if (!enabled || role !== 'master') {
      if (trailingTimerRef.current !== null) {
        window.clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setStatus('connecting');
    setErrorMsg(null);

    apiRequest<LiveSyncConfigResponse>('/api/live-sync/config')
      .then((cfg) => {
        if (!cancelled) {
          setPusherConfigured(cfg.configured);
        }
      })
      .catch(() => undefined);

    const handleScrollOrResize = () => {
      scheduleThrottledSync();
    };

    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });

    // Broadcast initial snapshot immediately when Master becomes active
    scheduleThrottledSync();

    return () => {
      cancelled = true;
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      if (trailingTimerRef.current !== null) {
        window.clearTimeout(trailingTimerRef.current);
        trailingTimerRef.current = null;
      }
    };
  }, [enabled, role, accountKey, scheduleThrottledSync]);

  // Re-emit when activeTab or dataVersion changes while Master is active
  useEffect(() => {
    if (!enabled || role !== 'master') return;
    scheduleThrottledSync();
  }, [enabled, role, activeTab, dataVersion, scheduleThrottledSync]);

  // Viewer lifecycle: subscribe via Pusher (+ WS + BroadcastChannel + resilient HTTP DB fallback polling)
  const lastRemoteVersionRef = useRef<number>(-1);
  const lastAppliedFingerprintRef = useRef<string>('');
  const scrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled || role !== 'viewer') {
      if (!enabled) {
        setStatus('idle');
        setTransport(null);
        setErrorMsg(null);
      }
      return;
    }

    let cancelled = false;
    let pusherInstance: Pusher | null = null;
    let channel: Channel | null = null;
    let pollTimer: number | null = null;
    let pollInFlight = false;
    let pusherLive = false;
    let bc: BroadcastChannel | null = null;

    setStatus('connecting');
    setErrorMsg(null);

    const applyRemoteEvent = (payload: LiveSyncEventPayload | null | undefined) => {
      if (cancelled || !payload) return;
      if (payload.senderId === senderIdRef.current) return;

      const fingerprint = `${payload.updatedAt || ''}|${payload.activeTab}|${payload.scrollRatio}|${payload.dataVersion}`;
      if (fingerprint === lastAppliedFingerprintRef.current) return;
      lastAppliedFingerprintRef.current = fingerprint;
      setLastSyncAt(payload.updatedAt || new Date().toISOString());

      const targetTab = typeof payload.activeTab === 'string' && payload.activeTab ? payload.activeTab : '';
      const tabWillChange = Boolean(targetTab && targetTab !== activeTabRef.current);
      if (tabWillChange) {
        onRemoteTabRef.current(targetTab);
      }

      const incomingVer = typeof payload.dataVersion === 'number' ? payload.dataVersion : 0;
      if (incomingVer > lastRemoteVersionRef.current || payload.updatedData) {
        if (incomingVer > lastRemoteVersionRef.current) {
          lastRemoteVersionRef.current = incomingVer;
        }
        onRemoteDataUpdateRef.current?.(payload.updatedData ?? null, incomingVer);
      }

      const ratio = typeof payload.scrollRatio === 'number' && Number.isFinite(payload.scrollRatio)
        ? Math.min(1, Math.max(0, payload.scrollRatio))
        : 0;

      const performSmoothScroll = () => {
        if (cancelled) return;
        const doc = document.documentElement;
        const scrollHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
        const maxScroll = Math.max(0, scrollHeight - window.innerHeight);
        const targetTop = Math.round(ratio * maxScroll);
        window.scrollTo({
          top: targetTop,
          behavior: 'smooth',
        });
      };

      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }

      if (tabWillChange) {
        scrollTimerRef.current = window.setTimeout(() => {
          scrollTimerRef.current = null;
          requestAnimationFrame(performSmoothScroll);
        }, 100);
      } else {
        requestAnimationFrame(performSmoothScroll);
      }
    };

    const startHttpFallbackPolling = () => {
      if (pollTimer !== null || cancelled) return;
      pollTimer = window.setInterval(async () => {
        if (cancelled || pusherLive || pollInFlight || document.visibilityState !== 'visible') return;
        pollInFlight = true;
        try {
          const stateRes = await apiRequest<{ state: LiveSyncEventPayload | null }>('/api/live-sync/state');
          if (!cancelled && !pusherLive) {
            setStatus('connected');
            setTransport((prev) => (prev === 'pusher' ? 'pusher' : 'http'));
            if (stateRes?.state) {
              applyRemoteEvent(stateRes.state);
            }
          }
        } catch {
          // Ignore transient poll error and retry next tick
        } finally {
          pollInFlight = false;
        }
      }, HTTP_FALLBACK_POLL_MS);
    };

    const stopHttpFallbackPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const handleWsEvent = (evt: Event) => {
      const customEvt = evt as CustomEvent<LiveSyncEventPayload>;
      if (customEvt.detail) {
        setTransport((prev) => prev || 'ws');
        setStatus('connected');
        applyRemoteEvent(customEvt.detail);
      }
    };

    window.addEventListener('dar:live-sync-ws', handleWsEvent);

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(`dar_live_cast_v1_${accountKey}`);
        bc.onmessage = (evt) => {
          if (evt.data && typeof evt.data === 'object') {
            applyRemoteEvent(evt.data as LiveSyncEventPayload);
          }
        };
      }
    } catch {
      bc = null;
    }

    const bootstrapViewer = async () => {
      try {
        const [cfg, stateRes] = await Promise.all([
          apiRequest<LiveSyncConfigResponse>('/api/live-sync/config'),
          apiRequest<{ state: LiveSyncEventPayload | null }>('/api/live-sync/state').catch(() => ({ state: null })),
        ]);

        if (cancelled) return;
        setPusherConfigured(cfg.configured);

        if (stateRes?.state) {
          applyRemoteEvent(stateRes.state);
        }

        // Start fast DB-backed polling immediately while Pusher connects (automatically paused once Pusher is live)
        startHttpFallbackPolling();

        if (cfg.configured && cfg.key) {
          pusherInstance = new Pusher(cfg.key, {
            cluster: cfg.cluster || 'eu',
            forceTLS: true,
            disableStats: true,
            channelAuthorization: {
              customHandler: ({ socketId, channelName }, callback) => {
                apiRequest<{ auth: string; channel_data?: string }>('/api/live-sync/auth', {
                  method: 'POST',
                  body: JSON.stringify({
                    socket_id: socketId,
                    channel_name: channelName,
                  }),
                })
                  .then((authData) => callback(null, authData))
                  .catch((authErr) => {
                    callback(
                      authErr instanceof Error ? authErr : new Error('فشل التحقق من قناة Pusher'),
                      null
                    );
                  });
              },
            },
          });

          pusherInstance.connection.bind('connected', () => {
            if (!cancelled) {
              setErrorMsg(null);
            }
          });

          pusherInstance.connection.bind('disconnected', () => {
            if (!cancelled) {
              pusherLive = false;
              setTransport('http');
              startHttpFallbackPolling();
            }
          });

          pusherInstance.connection.bind('unavailable', () => {
            if (!cancelled) {
              pusherLive = false;
              setStatus('connected');
              setTransport('http');
              startHttpFallbackPolling();
            }
          });

          pusherInstance.connection.bind('failed', () => {
            if (!cancelled) {
              pusherLive = false;
              setStatus('connected');
              setTransport('http');
              startHttpFallbackPolling();
            }
          });

          pusherInstance.connection.bind('error', (err: unknown) => {
            if (!cancelled) {
              pusherLive = false;
              setStatus('connected');
              setTransport('http');
              setErrorMsg(formatPusherErrorDetail(err));
              startHttpFallbackPolling();
            }
          });

          channel = pusherInstance.subscribe(cfg.channelName);
          channel.bind('pusher:subscription_succeeded', () => {
            if (!cancelled) {
              pusherLive = true;
              setStatus('connected');
              setTransport('pusher');
              setErrorMsg(null);
              stopHttpFallbackPolling();
            }
          });
          channel.bind('pusher:subscription_error', (err: unknown) => {
            if (!cancelled) {
              pusherLive = false;
              setStatus('connected');
              setTransport('http');
              setErrorMsg(formatPusherErrorDetail(err));
              startHttpFallbackPolling();
            }
          });
          channel.bind('live-sync:update', (payload: LiveSyncEventPayload) => {
            if (!cancelled) {
              pusherLive = true;
              setStatus('connected');
              setTransport('pusher');
              setErrorMsg(null);
              stopHttpFallbackPolling();
              applyRemoteEvent(payload);
            }
          });
        } else {
          setStatus('connected');
          setTransport('http');
        }
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(err instanceof Error ? err.message : 'تعذر تفعيل وضع المشاهدة المباشر.');
        }
      }
    };

    void bootstrapViewer();

    return () => {
      cancelled = true;
      stopHttpFallbackPolling();
      window.removeEventListener('dar:live-sync-ws', handleWsEvent);
      if (bc) {
        bc.close();
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (channel) {
        channel.unbind_all();
      }
      if (pusherInstance) {
        pusherInstance.disconnect();
      }
    };
  }, [enabled, role, accountKey]);

  const toggleEnabled = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      if (!next) {
        setStatus('idle');
        setTransport(null);
        setErrorMsg(null);
      }
      return next;
    });
  }, []);

  return {
    enabled,
    setEnabled,
    toggleEnabled,
    role,
    setRole,
    status,
    transport,
    pusherConfigured,
    lastSyncAt,
    errorMsg,
  };
}
