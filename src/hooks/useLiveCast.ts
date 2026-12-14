import { useCallback, useEffect, useRef, useState } from 'react';
import Pusher from 'pusher-js';
import type { Channel } from 'pusher-js';
import { apiRequest } from '../lib/api';
import { isRealtimeWsOpen } from './useRealtime';

export type LiveCastStatus = 'idle' | 'connecting' | 'connected' | 'error';
export type LiveCastTransport = 'pusher' | 'ws' | 'http' | null;

export interface ElementDescriptor {
  syncId?: string;
  id?: string;
  name?: string;
  tag: string;
  inputType?: string;
  ariaLabel?: string;
  placeholder?: string;
  text?: string;
  nthPath?: string;
}

export interface LiveSyncDomAction {
  type: 'click' | 'input' | 'change';
  descriptor: ElementDescriptor;
  value?: string;
  checked?: boolean;
}

export interface LiveSyncEventPayload {
  senderId: string;
  seq?: number;
  kind?: 'state' | 'action' | 'ai';
  accountScope?: string;
  activeTab: string;
  scrollRatio: number;
  dataVersion: number;
  updatedData?: Record<string, unknown> | null;
  action?: LiveSyncDomAction | null;
  aiEvent?: Record<string, unknown> | null;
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

// Ultra-responsive 60fps direct socket lane + leading-edge 32ms input coalesce + adaptive HTTP fallback
const DIRECT_THROTTLE_MS = 16;
const API_THROTTLE_MS = 110;
const INPUT_THROTTLE_MS = 32;
const HTTP_FAST_POLL_MS = 135;
const HTTP_IDLE_POLL_MS = 320;
const HTTP_IDLE_AFTER_MS = 4_000;
const INITIAL_HYDRATE_MAX_AGE_MS = 180_000;

function generateSenderId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback
  }
  return `peer_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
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
  return 'البث المباشر مستمر تلقائياً بأقصى سرعة متاحة.';
}

/**
 * Unlock browser audio engine on explicit user click so subsequent remote AI voice / TTS plays reliably
 */
function unlockBrowserAudioEngine() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const w = window as unknown as { __darSharedAudioCtx?: AudioContext };
      const ctx = w.__darSharedAudioCtx || new AudioCtx();
      w.__darSharedAudioCtx = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch {
    // Ignore autoplay restriction errors
  }
}

function computeNthPath(el: HTMLElement): string {
  const parts: string[] = [];
  let cur: HTMLElement | null = el;
  let depth = 0;
  while (cur && cur.tagName && cur.id !== 'root' && cur.tagName.toLowerCase() !== 'body' && depth < 12) {
    const tag = cur.tagName.toLowerCase();
    const parent: HTMLElement | null = cur.parentElement;
    if (!parent) break;
    const sameTagSiblings = Array.from(parent.children).filter(
      (c) => c.tagName.toLowerCase() === tag
    );
    const idx = sameTagSiblings.indexOf(cur) + 1;
    parts.unshift(`${tag}:nth-of-type(${Math.max(1, idx)})`);
    cur = parent;
    depth++;
  }
  return parts.join(' > ');
}

function isElementVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  if (!htmlEl || !htmlEl.isConnected) return false;
  if (htmlEl.offsetParent === null && getComputedStyle(htmlEl).position !== 'fixed') return false;
  const rect = htmlEl.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function buildElementDescriptor(el: HTMLElement): ElementDescriptor {
  const tag = el.tagName.toLowerCase();
  const syncId = el.getAttribute('data-sync-id')?.trim() || undefined;
  const id = el.id?.trim() || undefined;
  const name = el.getAttribute('name')?.trim() || undefined;
  const inputType =
    el instanceof HTMLInputElement ? (el.type || 'text').toLowerCase() : undefined;
  const ariaLabel =
    (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().slice(0, 64) || undefined;
  const placeholder = (el.getAttribute('placeholder') || '').trim().slice(0, 64) || undefined;
  const rawText = (el.textContent || '').replace(/\s+/g, ' ').trim();
  const text = rawText && rawText.length <= 72 ? rawText : undefined;
  const nthPath = computeNthPath(el) || undefined;

  return {
    ...(syncId ? { syncId } : {}),
    ...(id ? { id } : {}),
    ...(name ? { name } : {}),
    tag,
    ...(inputType ? { inputType } : {}),
    ...(ariaLabel ? { ariaLabel } : {}),
    ...(placeholder ? { placeholder } : {}),
    ...(text ? { text } : {}),
    ...(nthPath ? { nthPath } : {}),
  };
}

function cssEscapeSafe(val: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(val);
  }
  return val.replace(/["\\]/g, '\\$&');
}

function resolveElementByDescriptor(desc: ElementDescriptor): HTMLElement | null {
  if (!desc || !desc.tag) return null;

  if (desc.syncId) {
    const matched = Array.from(
      document.querySelectorAll(`[data-sync-id="${cssEscapeSafe(desc.syncId)}"]`)
    );
    const vis = matched.find(isElementVisible) || matched[0];
    if (vis instanceof HTMLElement) return vis;
  }

  if (desc.id) {
    const byId = document.getElementById(desc.id);
    if (byId) return byId;
  }

  if (desc.name) {
    const byName = Array.from(
      document.querySelectorAll(`${desc.tag}[name="${cssEscapeSafe(desc.name)}"]`)
    );
    const vis = byName.find(isElementVisible) || byName[0];
    if (vis instanceof HTMLElement) return vis;
  }

  if (desc.nthPath) {
    try {
      const rootEl = document.getElementById('root') || document.body;
      const node = rootEl.querySelector(desc.nthPath);
      if (node instanceof HTMLElement && node.tagName.toLowerCase() === desc.tag && isElementVisible(node)) {
        return node;
      }
    } catch {
      // Ignore invalid selector
    }
  }

  const candidates = Array.from(document.querySelectorAll(desc.tag)).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement &&
      isElementVisible(el) &&
      !el.closest('[data-sync-ignore="true"]')
  );

  if (desc.placeholder) {
    const found = candidates.find(
      (c) => (c.getAttribute('placeholder') || '').trim() === desc.placeholder
    );
    if (found) return found;
  }

  if (desc.ariaLabel) {
    const found = candidates.find(
      (c) =>
        (c.getAttribute('aria-label') || c.getAttribute('title') || '').trim() === desc.ariaLabel
    );
    if (found) return found;
  }

  if (desc.text) {
    const found = candidates.find(
      (c) => (c.textContent || '').replace(/\s+/g, ' ').trim() === desc.text
    );
    if (found) return found;
  }

  return null;
}

function setReactInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  nextValue: string
) {
  if (el instanceof HTMLSelectElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    if (setter) setter.call(el, nextValue);
    else el.value = nextValue;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, nextValue);
  else el.value = nextValue;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function useLiveCast({
  accountKey,
  activeTab,
  dataVersion,
  updatedData = null,
  onRemoteTab,
  onRemoteDataUpdate,
}: UseLiveCastOptions) {
  const prefStorageKey = `dar_live_cast_peer_v2_${accountKey}`;
  const cfgCacheKey = `dar_live_sync_cfg_v1_${accountKey}`;

  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      const raw = sessionStorage.getItem(prefStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { enabled?: boolean };
        return Boolean(parsed.enabled);
      }
    } catch {
      // Ignore
    }
    return false;
  });

  const [status, setStatus] = useState<LiveCastStatus>('idle');
  const [transport, setTransport] = useState<LiveCastTransport>(null);
  const [pusherConfigured, setPusherConfigured] = useState<boolean | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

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

  // Persistent transport refs (zero per-event allocation!)
  const channelRef = useRef<Channel | null>(null);
  const channelSubscribedRef = useRef<boolean>(false);
  const wsLiveRef = useRef<boolean>(isRealtimeWsOpen());
  const persistentBcRef = useRef<BroadcastChannel | null>(null);

  // Bidirectional loop-prevention & scroll guards
  const isApplyingRemoteRef = useRef<boolean>(false);
  const suppressScrollUntilRef = useRef<number>(0);
  const suppressTabEmitRef = useRef<boolean>(false);

  // Activity timestamp for adaptive polling frequency
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastServerUpdatedAtRef = useRef<string>('');

  // Persist enabled preference per account in current browser session
  useEffect(() => {
    try {
      sessionStorage.setItem(prefStorageKey, JSON.stringify({ enabled }));
    } catch {
      // Ignore
    }
  }, [prefStorageKey, enabled]);

  const lastDirectAtRef = useRef<number>(0);
  const directTimerRef = useRef<number | null>(null);
  const lastApiAtRef = useRef<number>(0);
  const apiTimerRef = useRef<number | null>(null);
  const stateApiInFlightRef = useRef<boolean>(false);
  const pendingStateApiRef = useRef<LiveSyncEventPayload | null>(null);
  const priorityInFlightCountRef = useRef<number>(0);

  const buildSnapshot = useCallback(
    (overrides?: Partial<LiveSyncEventPayload>): LiveSyncEventPayload => {
      seqRef.current += 1;
      return {
        senderId: senderIdRef.current,
        seq: seqRef.current,
        kind: overrides?.kind || 'state',
        accountScope: accountKey,
        activeTab: activeTabRef.current,
        scrollRatio: getCurrentScrollRatio(),
        dataVersion: dataVersionRef.current,
        updatedData: overrides?.kind && overrides.kind !== 'state' ? null : updatedDataRef.current,
        ...(overrides?.action ? { action: overrides.action } : {}),
        ...(overrides?.aiEvent ? { aiEvent: overrides.aiEvent } : {}),
        updatedAt: new Date().toISOString(),
      };
    },
    [accountKey]
  );

  // Simultaneous multi-transport 0ms race: BroadcastChannel + Open /ws Socket + Pusher Direct Socket
  const emitDirectChannels = useCallback((snapshot: LiveSyncEventPayload) => {
    lastDirectAtRef.current = Date.now();
    lastActivityAtRef.current = lastDirectAtRef.current;

    // Lane 1: Same-browser BroadcastChannel (<0.2ms, zero allocation)
    if (persistentBcRef.current) {
      try {
        persistentBcRef.current.postMessage(snapshot);
      } catch {
        // Ignore
      }
    }

    // Lane 2: Direct Full-Duplex WebSocket /ws (~1-4ms, zero DB auth overhead!)
    if (wsLiveRef.current) {
      try {
        window.dispatchEvent(new CustomEvent('dar:ws-emit-live-sync', { detail: snapshot }));
        setStatus('connected');
        if (!channelSubscribedRef.current) {
          setTransport('ws');
        }
        setLastSyncAt(snapshot.updatedAt || new Date().toISOString());
      } catch {
        // Ignore
      }
    }

    // Lane 3: Direct Pusher Client Event Socket (~15-25ms global)
    const ch = channelRef.current;
    if (ch && channelSubscribedRef.current) {
      try {
        const sent = ch.trigger('client-live-sync', snapshot);
        if (sent) {
          setStatus('connected');
          setTransport('pusher');
          setLastSyncAt(snapshot.updatedAt || new Date().toISOString());
        }
      } catch {
        // HTTP lane handles persistence & server Pusher trigger
      }
    }
  }, []);

  // Fast concurrent priority HTTP lane for clicks/inputs/AI (never blocked by scroll POSTs!)
  const sendPriorityApi = useCallback(async (snapshot: LiveSyncEventPayload) => {
    // When full-duplex /ws is open, /ws server handler relays & triggers DB+Pusher asynchronously with 0 HTTP latency!
    if (wsLiveRef.current) return;
    if (priorityInFlightCountRef.current >= 2) return;

    priorityInFlightCountRef.current += 1;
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
      setTransport(res.pusherDelivered || channelSubscribedRef.current ? 'pusher' : 'http');
      setErrorMsg(res.pusherError ? `تنبيه Pusher (${res.pusherError}) — المزامنة مستمرة عبر الخادم` : null);
      setLastSyncAt(res.event?.updatedAt || snapshot.updatedAt || new Date().toISOString());
    } catch (err) {
      if (!channelSubscribedRef.current && !wsLiveRef.current) {
        setStatus('error');
      }
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال المزامنة المباشرة.');
    } finally {
      priorityInFlightCountRef.current = Math.max(0, priorityInFlightCountRef.current - 1);
    }
  }, []);

  // Coalesced state/scroll HTTP lane (skipped when /ws is already handling relay + persistence)
  const sendStateApi = useCallback(async (snapshot: LiveSyncEventPayload) => {
    if (wsLiveRef.current) return;
    if (stateApiInFlightRef.current) {
      pendingStateApiRef.current = snapshot;
      return;
    }
    stateApiInFlightRef.current = true;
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
      setTransport(res.pusherDelivered || channelSubscribedRef.current ? 'pusher' : 'http');
      setErrorMsg(res.pusherError ? `تنبيه Pusher (${res.pusherError}) — المزامنة مستمرة عبر الخادم` : null);
      setLastSyncAt(res.event?.updatedAt || snapshot.updatedAt || new Date().toISOString());
    } catch (err) {
      if (!channelSubscribedRef.current && !wsLiveRef.current) {
        setStatus('error');
      }
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إرسال المزامنة المباشرة.');
    } finally {
      stateApiInFlightRef.current = false;
      const queued = pendingStateApiRef.current;
      if (queued) {
        pendingStateApiRef.current = null;
        void sendStateApi(queued);
      }
    }
  }, []);

  const broadcastNow = useCallback(
    (overrides?: Partial<LiveSyncEventPayload>) => {
      if (!enabledRef.current) return;
      const snap = buildSnapshot(overrides);
      emitDirectChannels(snap);
      if (snap.kind && snap.kind !== 'state') {
        void sendPriorityApi(snap);
      } else {
        void sendStateApi(snap);
      }
    },
    [buildSnapshot, emitDirectChannels, sendPriorityApi, sendStateApi]
  );

  const triggerSync = useCallback(
    (immediate = false) => {
      if (!enabledRef.current) return;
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
        void sendPriorityApi(snap);
        return;
      }

      // Leading + trailing 60fps direct WebSocket / Pusher client-event lane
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

      // HTTP state fallback lane (no-op when /ws is live!)
      if (!wsLiveRef.current) {
        const apiElapsed = now - lastApiAtRef.current;
        if (apiElapsed >= API_THROTTLE_MS) {
          if (apiTimerRef.current !== null) {
            window.clearTimeout(apiTimerRef.current);
            apiTimerRef.current = null;
          }
          void sendStateApi(buildSnapshot());
        } else if (apiTimerRef.current === null) {
          apiTimerRef.current = window.setTimeout(() => {
            apiTimerRef.current = null;
            void sendStateApi(buildSnapshot());
          }, API_THROTTLE_MS - apiElapsed);
        }
      }
    },
    [buildSnapshot, emitDirectChannels, sendPriorityApi, sendStateApi]
  );

  // Initialize lastRemoteVersionRef cleanly from current local dataVersion so bare scroll ticks never trigger full dashboard reload!
  const lastRemoteVersionRef = useRef<number>(dataVersion);
  const lastSeqBySenderRef = useRef<Map<string, number>>(new Map());
  const lastAppliedFingerprintRef = useRef<string>('');
  const scrollTimerRef = useRef<number | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const targetScrollTopRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      if (directTimerRef.current !== null) {
        window.clearTimeout(directTimerRef.current);
        directTimerRef.current = null;
      }
      if (apiTimerRef.current !== null) {
        window.clearTimeout(apiTimerRef.current);
        apiTimerRef.current = null;
      }
      channelRef.current = null;
      channelSubscribedRef.current = false;
      setStatus('idle');
      setTransport(null);
      setErrorMsg(null);
      return;
    }

    lastRemoteVersionRef.current = dataVersionRef.current;
    wsLiveRef.current = isRealtimeWsOpen();

    let cancelled = false;
    let pusherInstance: Pusher | null = null;
    let channel: Channel | null = null;
    let pollTimer: number | null = null;
    let pollInFlight = false;
    let pusherLive = false;
    let inputThrottleTimer: number | null = null;
    let lastInputEmitAt = 0;
    let pendingInputAction: LiveSyncDomAction | null = null;

    setStatus(wsLiveRef.current ? 'connected' : 'connecting');
    if (wsLiveRef.current) setTransport('ws');
    setErrorMsg(null);

    // 1-frame immediate scroll convergence (eliminates multi-frame lerp lag!)
    const driveZeroLagScroll = (ratio: number) => {
      const doc = document.documentElement;
      const scrollHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
      const maxScroll = Math.max(0, scrollHeight - window.innerHeight);
      const targetTop = Math.round(ratio * maxScroll);
      targetScrollTopRef.current = targetTop;
      suppressScrollUntilRef.current = Date.now() + 260;

      if (rafScrollRef.current !== null) return;
      rafScrollRef.current = requestAnimationFrame(() => {
        rafScrollRef.current = null;
        if (cancelled || targetScrollTopRef.current === null) return;
        suppressScrollUntilRef.current = Date.now() + 260;
        window.scrollTo({ top: targetScrollTopRef.current, behavior: 'auto' });
      });
    };

    const applyRemoteDomAction = (action: LiveSyncDomAction) => {
      const target = resolveElementByDescriptor(action.descriptor);
      if (!target) return;

      isApplyingRemoteRef.current = true;
      suppressScrollUntilRef.current = Date.now() + 300;
      try {
        if (action.type === 'click') {
          target.click();
        } else if (
          (action.type === 'input' || action.type === 'change') &&
          (target instanceof HTMLInputElement ||
            target instanceof HTMLTextAreaElement ||
            target instanceof HTMLSelectElement)
        ) {
          if (target instanceof HTMLInputElement && (target.type === 'checkbox' || target.type === 'radio')) {
            const desired = Boolean(action.checked);
            if (target.checked !== desired) {
              target.click();
            }
          } else if (typeof action.value === 'string' && target.value !== action.value) {
            setReactInputValue(target, action.value);
          }
        }
      } catch {
        // Ignore DOM mismatch safely
      } finally {
        window.setTimeout(() => {
          isApplyingRemoteRef.current = false;
        }, 45);
      }
    };

    const applyRemoteEvent = (payload: LiveSyncEventPayload | null | undefined, fromInitialHydrate = false) => {
      if (cancelled || !payload) return;
      if (payload.senderId === senderIdRef.current) return;

      if (payload.updatedAt) {
        lastServerUpdatedAtRef.current = payload.updatedAt;
      }

      if (fromInitialHydrate && payload.updatedAt) {
        const age = Date.now() - Date.parse(payload.updatedAt);
        if (!Number.isFinite(age) || age > INITIAL_HYDRATE_MAX_AGE_MS) {
          return;
        }
      }

      if (typeof payload.seq === 'number' && payload.seq > 0) {
        const prevSeq = lastSeqBySenderRef.current.get(payload.senderId) || 0;
        if (payload.seq <= prevSeq) return;
        lastSeqBySenderRef.current.set(payload.senderId, payload.seq);
      } else {
        const fingerprint = `${payload.updatedAt || ''}|${payload.kind || 'state'}|${payload.activeTab}|${payload.scrollRatio}|${payload.dataVersion}`;
        if (fingerprint === lastAppliedFingerprintRef.current) return;
        lastAppliedFingerprintRef.current = fingerprint;
      }

      lastActivityAtRef.current = Date.now();
      setLastSyncAt(payload.updatedAt || new Date().toISOString());

      const targetTab = typeof payload.activeTab === 'string' && payload.activeTab ? payload.activeTab : '';
      const tabWillChange = Boolean(targetTab && targetTab !== activeTabRef.current);
      if (tabWillChange) {
        suppressTabEmitRef.current = true;
        onRemoteTabRef.current(targetTab);
        window.setTimeout(() => {
          suppressTabEmitRef.current = false;
        }, 90);
      }

      // Only trigger silent dashboard data reload when peer's dataVersion actually increases!
      const incomingVer = typeof payload.dataVersion === 'number' ? payload.dataVersion : 0;
      if (!fromInitialHydrate && incomingVer > lastRemoteVersionRef.current) {
        lastRemoteVersionRef.current = incomingVer;
        onRemoteDataUpdateRef.current?.(payload.updatedData ?? null, incomingVer);
      }

      if (!fromInitialHydrate) {
        if (payload.kind === 'action' && payload.action) {
          applyRemoteDomAction(payload.action);
        }
        if (payload.kind === 'ai' && payload.aiEvent) {
          window.dispatchEvent(new CustomEvent('dar:ai-sync-in', { detail: payload.aiEvent }));
        }
      }

      if (payload.kind === 'state' || tabWillChange) {
        const ratio =
          typeof payload.scrollRatio === 'number' && Number.isFinite(payload.scrollRatio)
            ? Math.min(1, Math.max(0, payload.scrollRatio))
            : 0;

        if (scrollTimerRef.current !== null) {
          window.clearTimeout(scrollTimerRef.current);
          scrollTimerRef.current = null;
        }

        if (tabWillChange) {
          requestAnimationFrame(() => {
            if (!cancelled) driveZeroLagScroll(ratio);
          });
          scrollTimerRef.current = window.setTimeout(() => {
            scrollTimerRef.current = null;
            if (!cancelled) driveZeroLagScroll(ratio);
          }, 48);
        } else if (payload.kind === 'state') {
          driveZeroLagScroll(ratio);
        }
      }
    };

    const scheduleAdaptivePoll = () => {
      if (cancelled || pusherLive || wsLiveRef.current) return;
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
      }
      const idleMs = Date.now() - lastActivityAtRef.current;
      const delay = idleMs < HTTP_IDLE_AFTER_MS ? HTTP_FAST_POLL_MS : HTTP_IDLE_POLL_MS;
      pollTimer = window.setTimeout(async () => {
        pollTimer = null;
        if (cancelled || pusherLive || wsLiveRef.current) return;
        if (!pollInFlight) {
          pollInFlight = true;
          try {
            const sinceParam = lastServerUpdatedAtRef.current
              ? `?since=${encodeURIComponent(lastServerUpdatedAtRef.current)}`
              : '';
            const stateRes = await apiRequest<{
              unchanged?: boolean;
              state?: LiveSyncEventPayload | null;
            }>(`/api/live-sync/state${sinceParam}`);
            if (!cancelled && !pusherLive && !wsLiveRef.current) {
              setStatus('connected');
              setTransport((prev) => (prev === 'pusher' ? 'pusher' : 'http'));
              if (!stateRes?.unchanged && stateRes?.state) {
                applyRemoteEvent(stateRes.state);
              }
            }
          } catch {
            // Retry silently without reload
          } finally {
            pollInFlight = false;
          }
        }
        scheduleAdaptivePoll();
      }, delay);
    };

    const stopHttpFallbackPolling = () => {
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    // Global Trusted User Click Mirroring (0ms immediate dispatch)
    const handleGlobalClick = (e: MouseEvent) => {
      if (!enabledRef.current || !e.isTrusted || isApplyingRemoteRef.current) return;
      const rawTarget = e.target as HTMLElement | null;
      if (!rawTarget) return;
      const el = rawTarget.closest(
        'button, a[href], [role="button"], [role="tab"], input[type="checkbox"], input[type="radio"], summary, label'
      ) as HTMLElement | null;
      if (!el) return;
      if (
        el.closest('[data-sync-ignore="true"]') ||
        el.closest('[data-sync-self-managed="true"]') ||
        el.closest('aside nav') ||
        el.closest('[data-sync-tab-bar="true"]')
      ) {
        return;
      }
      if (el instanceof HTMLAnchorElement && el.target === '_blank') return;
      if (el instanceof HTMLInputElement && (el.type === 'password' || el.type === 'file')) return;

      const descriptor = buildElementDescriptor(el);
      broadcastNow({
        kind: 'action',
        action: { type: 'click', descriptor },
      });
    };

    // Leading-edge 0ms + 32ms coalesced typing/select mirror (never mirrors password/file inputs)
    const handleGlobalInput = (e: Event) => {
      if (!enabledRef.current || !e.isTrusted || isApplyingRemoteRef.current) return;
      const el = e.target;
      if (
        !(
          el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement ||
          el instanceof HTMLSelectElement
        )
      ) {
        return;
      }
      if (el.closest('[data-sync-ignore="true"]')) return;
      if (el instanceof HTMLInputElement) {
        const t = (el.type || 'text').toLowerCase();
        if (t === 'password' || t === 'file' || t === 'hidden') return;
        if (t === 'checkbox' || t === 'radio') {
          broadcastNow({
            kind: 'action',
            action: {
              type: 'change',
              descriptor: buildElementDescriptor(el),
              checked: el.checked,
            },
          });
          return;
        }
      }

      const act: LiveSyncDomAction = {
        type: el instanceof HTMLSelectElement ? 'change' : 'input',
        descriptor: buildElementDescriptor(el),
        value: el.value.slice(0, 2500),
      };

      const now = Date.now();
      if (now - lastInputEmitAt >= INPUT_THROTTLE_MS) {
        lastInputEmitAt = now;
        pendingInputAction = null;
        if (inputThrottleTimer !== null) {
          window.clearTimeout(inputThrottleTimer);
          inputThrottleTimer = null;
        }
        broadcastNow({ kind: 'action', action: act });
      } else {
        pendingInputAction = act;
        if (inputThrottleTimer === null) {
          inputThrottleTimer = window.setTimeout(() => {
            inputThrottleTimer = null;
            if (pendingInputAction && enabledRef.current) {
              lastInputEmitAt = Date.now();
              const nextAct = pendingInputAction;
              pendingInputAction = null;
              broadcastNow({ kind: 'action', action: nextAct });
            }
          }, INPUT_THROTTLE_MS - (now - lastInputEmitAt));
        }
      }
    };

    const handleScrollOrResize = () => {
      if (!enabledRef.current || isApplyingRemoteRef.current) return;
      if (Date.now() < suppressScrollUntilRef.current) return;
      triggerSync(false);
    };

    const handleAiSyncOut = (evt: Event) => {
      const detail = (evt as CustomEvent<Record<string, unknown>>).detail;
      if (!detail || !enabledRef.current) return;
      broadcastNow({ kind: 'ai', aiEvent: detail });
    };

    const handleWsEvent = (evt: Event) => {
      const customEvt = evt as CustomEvent<LiveSyncEventPayload>;
      if (customEvt.detail) {
        wsLiveRef.current = true;
        stopHttpFallbackPolling();
        setTransport((prev) => (prev === 'pusher' ? 'pusher' : 'ws'));
        setStatus('connected');
        applyRemoteEvent(customEvt.detail);
      }
    };

    const handleWsState = (evt: Event) => {
      const connected = Boolean((evt as CustomEvent<{ connected?: boolean }>).detail?.connected);
      wsLiveRef.current = connected;
      if (connected) {
        stopHttpFallbackPolling();
        setStatus('connected');
        setTransport((prev) => (prev === 'pusher' ? 'pusher' : 'ws'));
      } else if (!pusherLive) {
        scheduleAdaptivePoll();
      }
    };

    document.addEventListener('click', handleGlobalClick, true);
    document.addEventListener('input', handleGlobalInput, true);
    document.addEventListener('change', handleGlobalInput, true);
    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('dar:ai-sync-out', handleAiSyncOut);
    window.addEventListener('dar:live-sync-ws', handleWsEvent);
    window.addEventListener('dar:ws-state', handleWsState);

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel(`dar_live_cast_v1_${accountKey}`);
        persistentBcRef.current = bc;
        bc.onmessage = (evt) => {
          if (evt.data && typeof evt.data === 'object') {
            applyRemoteEvent(evt.data as LiveSyncEventPayload);
          }
        };
      }
    } catch {
      persistentBcRef.current = null;
    }

    const connectPusher = (cfg: LiveSyncConfigResponse) => {
      if (cancelled || !cfg.configured || !cfg.key || pusherInstance) return;
      pusherInstance = new Pusher(cfg.key, {
        cluster: cfg.cluster || 'eu',
        forceTLS: true,
        disableStats: true,
        enabledTransports: ['ws', 'wss'],
        activityTimeout: 20_000,
        pongTimeout: 6_000,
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
        if (!cancelled) setErrorMsg(null);
      });
      pusherInstance.connection.bind('disconnected', () => {
        if (!cancelled) {
          pusherLive = false;
          channelSubscribedRef.current = false;
          setTransport(wsLiveRef.current ? 'ws' : 'http');
          if (!wsLiveRef.current) scheduleAdaptivePoll();
        }
      });
      pusherInstance.connection.bind('unavailable', () => {
        if (!cancelled) {
          pusherLive = false;
          channelSubscribedRef.current = false;
          setStatus('connected');
          setTransport(wsLiveRef.current ? 'ws' : 'http');
          if (!wsLiveRef.current) scheduleAdaptivePoll();
        }
      });
      pusherInstance.connection.bind('failed', () => {
        if (!cancelled) {
          pusherLive = false;
          channelSubscribedRef.current = false;
          setStatus('connected');
          setTransport(wsLiveRef.current ? 'ws' : 'http');
          if (!wsLiveRef.current) scheduleAdaptivePoll();
        }
      });
      pusherInstance.connection.bind('error', (err: unknown) => {
        if (!cancelled) {
          pusherLive = false;
          channelSubscribedRef.current = false;
          setStatus('connected');
          setTransport(wsLiveRef.current ? 'ws' : 'http');
          setErrorMsg(formatPusherErrorDetail(err));
          if (!wsLiveRef.current) scheduleAdaptivePoll();
        }
      });

      channel = pusherInstance.subscribe(cfg.channelName);
      channelRef.current = channel;

      channel.bind('pusher:subscription_succeeded', () => {
        if (!cancelled) {
          pusherLive = true;
          channelSubscribedRef.current = true;
          setStatus('connected');
          setTransport('pusher');
          setErrorMsg(null);
          stopHttpFallbackPolling();
        }
      });
      channel.bind('pusher:subscription_error', (err: unknown) => {
        if (!cancelled) {
          pusherLive = false;
          channelSubscribedRef.current = false;
          setStatus('connected');
          setTransport(wsLiveRef.current ? 'ws' : 'http');
          setErrorMsg(formatPusherErrorDetail(err));
          if (!wsLiveRef.current) scheduleAdaptivePoll();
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

      channel.bind('client-live-sync', onPusherPayload);
      channel.bind('live-sync:update', onPusherPayload);
    };

    const bootstrapPeer = async () => {
      // Connect immediately using cached Pusher config while refreshing config & state in background
      let cachedCfg: LiveSyncConfigResponse | null = null;
      try {
        const rawCfg = sessionStorage.getItem(cfgCacheKey);
        if (rawCfg) cachedCfg = JSON.parse(rawCfg) as LiveSyncConfigResponse;
      } catch {
        cachedCfg = null;
      }

      if (cachedCfg?.configured && cachedCfg.key) {
        setPusherConfigured(true);
        connectPusher(cachedCfg);
      }

      try {
        const [cfg, stateRes] = await Promise.all([
          apiRequest<LiveSyncConfigResponse>('/api/live-sync/config'),
          apiRequest<{ state?: LiveSyncEventPayload | null }>('/api/live-sync/state').catch(() => ({
            state: null,
          })),
        ]);

        if (cancelled) return;
        setPusherConfigured(cfg.configured);
        try {
          sessionStorage.setItem(cfgCacheKey, JSON.stringify(cfg));
        } catch {
          // Ignore
        }

        if (stateRes?.state) {
          applyRemoteEvent(stateRes.state, true);
        }

        if (cfg.configured && cfg.key) {
          connectPusher(cfg);
        } else if (!wsLiveRef.current) {
          setStatus('connected');
          setTransport('http');
          scheduleAdaptivePoll();
        }
      } catch (err) {
        if (!cancelled && !wsLiveRef.current && !pusherLive) {
          setStatus('error');
          setErrorMsg(err instanceof Error ? err.message : 'تعذر تفعيل المزامنة المتبادلة.');
        }
      }
    };

    void bootstrapPeer();

    return () => {
      cancelled = true;
      channelRef.current = null;
      channelSubscribedRef.current = false;
      stopHttpFallbackPolling();
      document.removeEventListener('click', handleGlobalClick, true);
      document.removeEventListener('input', handleGlobalInput, true);
      document.removeEventListener('change', handleGlobalInput, true);
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('dar:ai-sync-out', handleAiSyncOut);
      window.removeEventListener('dar:live-sync-ws', handleWsEvent);
      window.removeEventListener('dar:ws-state', handleWsState);
      if (inputThrottleTimer !== null) window.clearTimeout(inputThrottleTimer);
      if (directTimerRef.current !== null) {
        window.clearTimeout(directTimerRef.current);
        directTimerRef.current = null;
      }
      if (apiTimerRef.current !== null) {
        window.clearTimeout(apiTimerRef.current);
        apiTimerRef.current = null;
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (rafScrollRef.current !== null) {
        cancelAnimationFrame(rafScrollRef.current);
        rafScrollRef.current = null;
      }
      if (persistentBcRef.current) {
        persistentBcRef.current.close();
        persistentBcRef.current = null;
      }
      if (channel) channel.unbind_all();
      if (pusherInstance) pusherInstance.disconnect();
    };
  }, [enabled, accountKey, cfgCacheKey, broadcastNow, triggerSync]);

  // Immediately broadcast tab or data changes initiated locally
  useEffect(() => {
    if (!enabled || suppressTabEmitRef.current) return;
    triggerSync(true);
  }, [enabled, activeTab, dataVersion, triggerSync]);

  const toggleEnabled = useCallback(() => {
    setEnabled((prev) => {
      const next = !prev;
      if (next) {
        unlockBrowserAudioEngine();
      } else {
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
    status,
    transport,
    pusherConfigured,
    lastSyncAt,
    errorMsg,
  };
}
