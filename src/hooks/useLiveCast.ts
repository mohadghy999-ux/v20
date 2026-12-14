import { useCallback, useEffect, useRef, useState } from 'react';
import Pusher from 'pusher-js';
import type { Channel } from 'pusher-js';
import { apiRequest } from '../lib/api';

export type LiveCastRole = 'master' | 'viewer';
export type LiveCastStatus = 'idle' | 'connecting' | 'connected' | 'error';
export type LiveCastTransport = 'pusher' | 'ws' | 'http' | null;

export interface LiveSyncEventPayload {
  senderId: string;
  seq?: number;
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

// Fast direct WebSocket client-event throttle (20fps) + server persistence throttle (120ms)
const DIRECT_THROTTLE_MS = 50;
const API_THROTTLE_MS = 120;
const HTTP_FALLBACK_POLL_MS = 220;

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
  if (code === 4001) {
    return 'مفتاح Pusher لا يطابق المنطقة (PUSHER_CLUSTER) — راجع قيمة eu / mt1 / ap2.';
  }
  if (code && msg) return `Pusher (${code}): ${msg}`;
  if (msg) return `Pusher: ${msg}`;
  return 'تعذر الاتصال بخادم Pusher — يعمل البث تلقائياً عبر الخادم.';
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
  const seqRef = useRef<number>(0);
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

  // Master's open Pusher private channel (allows 20ms direct Browser->Pusher->Browser client events!)
  const masterChannelRef = useRef<Channel | null>(null);
  const masterChannelSubscribedRef = useRef<boolean>(false);

  // Persist role/enabled preference per account within browser session
  useEffect(() => {
    try {
      sessionStorage.setItem(prefStorageKey, JSON.stringify({ enabled, role }));
    } catch {
      // Ignore storage errors
    }
  }, [prefStorageKey, enabled, role]);

  // Master: direct 50ms Pusher client-event & BroadcastChannel + 120ms API persistence
  const lastDirectAtRef = useRef<number>(0);
  const directTimerRef = useRef<number | null>(null);
  const lastApiAtRef = useRef<number>(0);
  const apiTimerRef = useRef<number | null>(null);
  const apiInFlightRef = useRef<boolean>(false);
  const apiQueuedRef = useRef<boolean>(false);

  const buildSnapshot = useCallback((): LiveSyncEventPayload => {
    seqRef.current += 1;
    return {
      senderId: senderIdRef.current,
      seq: seqRef.current,
      accountScope: accountKey,
      activeTab: activeTabRef.current,
      scrollRatio: getCurrentScrollRatio(),
      dataVersion: dataVersionRef.current,
      updatedData: updatedDataRef.current,
      updatedAt: new Date().toISOString(),
    };
  }, [accountKey]);

  const emitDirectChannels = useCallback((snapshot: LiveSyncEventPayload) => {
    lastDirectAtRef.current = Date.now();
    // 1) Same-browser instant sync (0ms)
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel(`dar_live_cast_v1_${accountKey}`);
        bc.postMessage(snapshot);
        bc.close();
      }
    } catch {
      // Ignore BroadcastChannel restriction
    }

    // 2) Direct Pusher WebSocket client event (~15-30ms cross-device, zero HTTP/DB hop!)
    const ch = masterChannelRef.current;
    if (ch && masterChannelSubscribedRef.current) {
      try {
        const sent = ch.trigger('client-live-sync', snapshot);
        if (sent) {
          setStatus('connected');
          setTransport('pusher');
          setLastSyncAt(snapshot.updatedAt || new Date().toISOString());
        }
      } catch {
        // Fallback continues via /api/live-sync below
      }
    }
  }, [accountKey]);

  const sendApiSnapshot = useCallback(async (snapshot: LiveSyncEventPayload) => {
    if (apiInFlightRef.current) {
      apiQueuedRef.current = true;
      return;
    }
    apiInFlightRef.current = true;
    lastApiAtRef.current = Date.now();
    try {
      const res = await apiRequest<{
        ok: boolean;
        pusherDelivered?: boolean;
        pusherError?: string | null;
        event?: LiveSyncEventPayload;
      }>('/api/live-sync', {
        method: 'POST',
        body: JSON.stringify(snapshot),
      });
      setStatus('connected');
      setTransport(res.pusherDelivered || masterChannelSubscribedRef.current ? 'pusher' : 'http');
      setErrorMsg(res.pusherError ? `تنبيه Pusher (${res.pusherError}) — البث مستمر عبر الخادم` : null);
      setLastSyncAt(res.event?.updatedAt || snapshot.updatedAt || new Date().toISOString());
    } catch (err) {
      if (!masterChannelSubscribedRef.current) {
        setStatus('error');
      }
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال المزامنة المباشرة.');
    } finally {
      apiInFlightRef.current = false;
      if (apiQueuedRef.current) {
        apiQueuedRef.current = false;
        const latest = buildSnapshot();
        void sendApiSnapshot(latest);
      }
    }
  }, [buildSnapshot]);

  const triggerSync = useCallback(
    (immediate = false) => {
      const now = Date.now();
      if (immediate) {
        if (directTimerRef.current !== null) {
          window.clearTimeout(directTimerRef.current);
          directTimerRef.current = null;
        }
        if (apiTimerRef.current !== null) {
          window.clearTimeout(apiTimerRef.current);
          apiTimerRef.current = null;
        }
        const snap = buildSnapshot();
        emitDirectChannels(snap);
        void sendApiSnapshot(snap);
        return;
      }

      // Direct WebSocket / BroadcastChannel lane (50ms)
      const directElapsed = now - lastDirectAtRef.current;
      if (directElapsed >= DIRECT_THROTTLE_MS) {
        if (directTimerRef.current !== null) {
          window.clearTimeout(directTimerRef.current);
          directTimerRef.current = null;
        }
        emitDirectChannels(buildSnapshot());
      } else if (directTimerRef.current === null) {
        directTimerRef.current = window.setTimeout(() => {
          directTimerRef.current = null;
          emitDirectChannels(buildSnapshot());
        }, DIRECT_THROTTLE_MS - directElapsed);
      }

      // Server persistence & fallback lane (120ms)
      const apiElapsed = now - lastApiAtRef.current;
      if (apiElapsed >= API_THROTTLE_MS) {
        if (apiTimerRef.current !== null) {
          window.clearTimeout(apiTimerRef.current);
          apiTimerRef.current = null;
        }
        void sendApiSnapshot(buildSnapshot());
      } else if (apiTimerRef.current === null) {
        apiTimerRef.current = window.setTimeout(() => {
          apiTimerRef.current = null;
          void sendApiSnapshot(buildSnapshot());
        }, API_THROTTLE_MS - apiElapsed);
      }
    },
    [buildSnapshot, emitDirectChannels, sendApiSnapshot]
  );

  // Master lifecycle: open Pusher socket for instant client events + track scroll/resize
  useEffect(() => {
    if (!enabled || role !== 'master') {
      if (directTimerRef.current !== null) {
        window.clearTimeout(directTimerRef.current);
        directTimerRef.current = null;
      }
      if (apiTimerRef.current !== null) {
        window.clearTimeout(apiTimerRef.current);
        apiTimerRef.current = null;
      }
      masterChannelRef.current = null;
      masterChannelSubscribedRef.current = false;
      return;
    }

    let cancelled = false;
    let pusherInstance: Pusher | null = null;
    let channel: Channel | null = null;

    setStatus('connecting');
    setErrorMsg(null);

    apiRequest<LiveSyncConfigResponse>('/api/live-sync/config')
      .then((cfg) => {
        if (cancelled) return;
        setPusherConfigured(cfg.configured);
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

          channel = pusherInstance.subscribe(cfg.channelName);
          masterChannelRef.current = channel;
          channel.bind('pusher:subscription_succeeded', () => {
            if (!cancelled) {
              masterChannelSubscribedRef.current = true;
              setStatus('connected');
              setTransport('pusher');
              // Push fresh snapshot over direct channel immediately once socket joins
              emitDirectChannels(buildSnapshot());
            }
          });
          channel.bind('pusher:subscription_error', () => {
            masterChannelSubscribedRef.current = false;
          });
        }
      })
      .catch(() => undefined);

    const handleScrollOrResize = () => {
      triggerSync(false);
    };

    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });

    // Broadcast initial snapshot immediately when Master becomes active
    triggerSync(true);

    return () => {
      cancelled = true;
      masterChannelRef.current = null;
      masterChannelSubscribedRef.current = false;
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      if (directTimerRef.current !== null) {
        window.clearTimeout(directTimerRef.current);
        directTimerRef.current = null;
      }
      if (apiTimerRef.current !== null) {
        window.clearTimeout(apiTimerRef.current);
        apiTimerRef.current = null;
      }
      if (channel) {
        channel.unbind_all();
      }
      if (pusherInstance) {
        pusherInstance.disconnect();
      }
    };
  }, [enabled, role, accountKey, triggerSync, emitDirectChannels, buildSnapshot]);

  // Re-emit IMMEDIATELY (0ms) when activeTab or dataVersion changes while Master is active
  useEffect(() => {
    if (!enabled || role !== 'master') return;
    triggerSync(true);
  }, [enabled, role, activeTab, dataVersion, triggerSync]);

  // Viewer lifecycle: subscribe via Pusher (client events + server events) + WS + BroadcastChannel + HTTP polling
  const lastRemoteVersionRef = useRef<number>(-1);
  const lastSeqBySenderRef = useRef<Map<string, number>>(new Map());
  const lastAppliedFingerprintRef = useRef<string>('');
  const scrollTimerRef = useRef<number | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const targetScrollTopRef = useRef<number | null>(null);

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

    const driveZeroLagScroll = (ratio: number, immediateSnap = false) => {
      const doc = document.documentElement;
      const scrollHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
      const maxScroll = Math.max(0, scrollHeight - window.innerHeight);
      const targetTop = Math.round(ratio * maxScroll);
      targetScrollTopRef.current = targetTop;

      if (immediateSnap) {
        if (rafScrollRef.current !== null) {
          cancelAnimationFrame(rafScrollRef.current);
          rafScrollRef.current = null;
        }
        window.scrollTo({ top: targetTop, behavior: 'auto' });
        return;
      }

      if (rafScrollRef.current !== null) return;

      const step = () => {
        if (cancelled || targetScrollTopRef.current === null) {
          rafScrollRef.current = null;
          return;
        }
        const currentY = Math.max(window.scrollY || 0, doc.scrollTop || 0, document.body?.scrollTop || 0);
        const destY = targetScrollTopRef.current;
        const diff = destY - currentY;

        if (Math.abs(diff) <= 2) {
          window.scrollTo({ top: destY, behavior: 'auto' });
          rafScrollRef.current = null;
          return;
        }

        // Ultra-responsive 60fps convergence (~2 frames, zero smooth-scroll rubber-band delay)
        const nextY = Math.round(currentY + diff * 0.55);
        window.scrollTo({ top: nextY, behavior: 'auto' });
        rafScrollRef.current = requestAnimationFrame(step);
      };

      rafScrollRef.current = requestAnimationFrame(step);
    };

    const applyRemoteEvent = (payload: LiveSyncEventPayload | null | undefined) => {
      if (cancelled || !payload) return;
      if (payload.senderId === senderIdRef.current) return;

      // Sequence deduplication across parallel transports (Client Event ~20ms vs Server Event ~100ms vs HTTP ~220ms)
      if (typeof payload.seq === 'number' && payload.seq > 0) {
        const prevSeq = lastSeqBySenderRef.current.get(payload.senderId) || 0;
        if (payload.seq <= prevSeq) return;
        lastSeqBySenderRef.current.set(payload.senderId, payload.seq);
      } else {
        const fingerprint = `${payload.updatedAt || ''}|${payload.activeTab}|${payload.scrollRatio}|${payload.dataVersion}`;
        if (fingerprint === lastAppliedFingerprintRef.current) return;
        lastAppliedFingerprintRef.current = fingerprint;
      }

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

      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }

      if (tabWillChange) {
        // Wait 1 frame + brief layout settle when switching tabs, then jump immediately to matching ratio
        requestAnimationFrame(() => {
          if (!cancelled) driveZeroLagScroll(ratio, true);
        });
        scrollTimerRef.current = window.setTimeout(() => {
          scrollTimerRef.current = null;
          if (!cancelled) driveZeroLagScroll(ratio, true);
        }, 60);
      } else {
        driveZeroLagScroll(ratio, false);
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

          const onPusherPayload = (payload: LiveSyncEventPayload) => {
            if (!cancelled) {
              pusherLive = true;
              setStatus('connected');
              setTransport('pusher');
              setErrorMsg(null);
              stopHttpFallbackPolling();
              applyRemoteEvent(payload);
            }
          };

          // Listen to BOTH direct ~20ms Client Events and server-triggered events!
          channel.bind('client-live-sync', onPusherPayload);
          channel.bind('live-sync:update', onPusherPayload);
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
      if (rafScrollRef.current !== null) {
        cancelAnimationFrame(rafScrollRef.current);
        rafScrollRef.current = null;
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
