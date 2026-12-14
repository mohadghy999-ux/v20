import { useEffect, useRef } from 'react';
import { getImpersonationId, getMemoryToken } from '../lib/api';

export interface RealtimeEvent {
  type: string;
  payload?: unknown;
}

const WS_STATE_GLOBAL_KEY = '__darRealtimeWsState';

function setGlobalWsOpen(open: boolean) {
  try {
    (window as unknown as Record<string, unknown>)[WS_STATE_GLOBAL_KEY] = open;
    window.dispatchEvent(new CustomEvent('dar:ws-state', { detail: { connected: open } }));
  } catch {
    // Ignore
  }
}

export function isRealtimeWsOpen(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as Record<string, unknown>)[WS_STATE_GLOBAL_KEY]);
}

export function useRealtime(
  kind: 'team' | 'user' | null,
  tokenVersion: number,
  onEvent: (event: RealtimeEvent) => void
) {
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    const token = getMemoryToken();
    if (!kind || !token) {
      setGlobalWsOpen(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let pollTimer: number | null = null;
    let closedByCleanup = false;
    let openedAtLeastOnce = false;
    let consecutiveFailures = 0;
    let authedOpen = false;

    const startFallbackPolling = () => {
      if (pollTimer !== null || closedByCleanup) return;
      pollTimer = window.setInterval(() => {
        if (!closedByCleanup && document.visibilityState === 'visible') {
          callbackRef.current({ type: 'support:poll' });
        }
      }, 45_000);
    };

    const handleEmitLiveSync = (evt: Event) => {
      const detail = (evt as CustomEvent<unknown>).detail;
      if (!detail || !ws || ws.readyState !== WebSocket.OPEN || !authedOpen) return;
      try {
        ws.send(
          JSON.stringify({
            type: 'live-sync:emit',
            impersonateId: getImpersonationId(),
            payload: detail,
          })
        );
      } catch {
        // Fallback channels handle delivery automatically
      }
    };

    window.addEventListener('dar:ws-emit-live-sync', handleEmitLiveSync);

    const stopPing = () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const connect = () => {
      if (closedByCleanup) return;
      const apiBase = (
        (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || ''
      ).trim();
      let url = '';
      if (apiBase && /^https?:\/\//i.test(apiBase)) {
        const parsed = new URL(apiBase);
        const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
        url = `${wsProto}//${parsed.host}/ws`;
      } else {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        url = `${proto}//${window.location.host}/ws`;
      }
      ws = new WebSocket(url);

      ws.onopen = () => {
        openedAtLeastOnce = true;
        consecutiveFailures = 0;
        if (pollTimer !== null) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
        ws?.send(
          JSON.stringify({
            type: 'auth',
            kind,
            token,
            impersonateId: getImpersonationId(),
          })
        );
        stopPing();
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('{"type":"ping"}');
            } catch {
              // Ignore
            }
          }
        }, 20_000);
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as RealtimeEvent;
          if (parsed.type === 'pong') return;
          if (parsed.type === 'auth:ok') {
            authedOpen = true;
            setGlobalWsOpen(true);
            return;
          }
          if (parsed.type === 'live-sync:update' && parsed.payload) {
            window.dispatchEvent(new CustomEvent('dar:live-sync-ws', { detail: parsed.payload }));
          }
          callbackRef.current(parsed);
        } catch {
          // Ignore invalid JSON
        }
      };

      ws.onclose = () => {
        authedOpen = false;
        setGlobalWsOpen(false);
        stopPing();
        if (closedByCleanup) return;
        consecutiveFailures++;
        if (!openedAtLeastOnce && consecutiveFailures >= 2) {
          // Serverless environment (e.g., Vercel) does not support persistent WebSockets:
          // switch gracefully to lightweight HTTP / Pusher transport without retries.
          startFallbackPolling();
          return;
        }
        const backoff = Math.min(2000, 450 * consecutiveFailures);
        reconnectTimer = window.setTimeout(connect, backoff);
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      authedOpen = false;
      setGlobalWsOpen(false);
      stopPing();
      window.removeEventListener('dar:ws-emit-live-sync', handleEmitLiveSync);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (ws) ws.close();
    };
  }, [kind, tokenVersion]);
}
