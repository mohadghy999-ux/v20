import Pusher from 'pusher';
import type { WebSocket } from 'ws';
import { db } from './db.ts';
import { broadcastLiveSyncToAccount, registerLiveSyncWsRelay } from './realtime.ts';

export interface LiveSyncAuthScope {
  kind: 'team' | 'user';
  role: 'team' | 'sheikh' | 'teacher' | 'student';
  userId?: number;
  teamSessionId?: number;
  impersonation?: {
    sessionId: number;
    studentId: number;
    studentName: string;
  };
}

export interface LiveSyncStatePayload {
  senderId: string;
  seq: number;
  kind?: 'state' | 'action' | 'ai';
  accountScope: string;
  activeTab: string;
  scrollRatio: number;
  dataVersion: number;
  updatedData: Record<string, unknown> | null;
  action?: Record<string, unknown> | null;
  aiEvent?: Record<string, unknown> | null;
  actorRole: string;
  updatedAt: string;
}

const MAX_UPDATED_DATA_BYTES = 16_384;
const MAX_EVENT_SUBPAYLOAD_BYTES = 6_144;
const latestStateByAccount = new Map<string, LiveSyncStatePayload>();
const lastDbPersistAtByAccount = new Map<string, number>();

let cachedPusher: Pusher | null = null;
let cachedSignature = '';

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

function readPusherCredentials(): {
  appId: string;
  key: string;
  secret: string;
  cluster: string;
} {
  const appId = cleanEnvValue(process.env.PUSHER_APP_ID);
  const key = cleanEnvValue(process.env.PUSHER_KEY || process.env.VITE_PUSHER_KEY);
  const secret = cleanEnvValue(process.env.PUSHER_SECRET);
  const cluster = cleanEnvValue(process.env.PUSHER_CLUSTER || process.env.VITE_PUSHER_CLUSTER) || 'eu';
  return { appId, key, secret, cluster };
}

export function isPusherConfigured(): boolean {
  const creds = readPusherCredentials();
  return Boolean(creds.appId && creds.key && creds.secret);
}

function getPusherClient(): Pusher | null {
  const creds = readPusherCredentials();
  if (!creds.appId || !creds.key || !creds.secret) {
    return null;
  }
  const sig = `${creds.appId}|${creds.key}|${creds.secret}|${creds.cluster}`;
  if (!cachedPusher || cachedSignature !== sig) {
    cachedPusher = new Pusher({
      appId: creds.appId,
      key: creds.key,
      secret: creds.secret,
      cluster: creds.cluster,
      useTLS: true,
    });
    cachedSignature = sig;
  }
  return cachedPusher;
}

export function resolveLiveSyncAccountKey(auth: LiveSyncAuthScope): string {
  if (auth.kind === 'team') {
    if (auth.impersonation?.studentId) {
      return `team_imp_${auth.impersonation.studentId}`;
    }
    return 'team';
  }
  return `user_${auth.userId || 0}`;
}

export function resolveLiveSyncChannel(auth: LiveSyncAuthScope): string {
  return `private-live-sync-${resolveLiveSyncAccountKey(auth)}`;
}

export function getLiveSyncClientConfig(auth: LiveSyncAuthScope): {
  configured: boolean;
  key: string | null;
  cluster: string;
  channelName: string;
  accountScope: string;
} {
  const creds = readPusherCredentials();
  const configured = Boolean(creds.appId && creds.key && creds.secret);
  return {
    configured,
    key: configured ? creds.key : null,
    cluster: creds.cluster,
    channelName: resolveLiveSyncChannel(auth),
    accountScope: resolveLiveSyncAccountKey(auth),
  };
}

export function authorizeLiveSyncChannel(
  auth: LiveSyncAuthScope,
  socketId: unknown,
  channelName: unknown
): { ok: true; authResponse: ReturnType<Pusher['authorizeChannel']> } | { ok: false; status: number; error: string } {
  const pusher = getPusherClient();
  if (!pusher) {
    return {
      ok: false,
      status: 503,
      error: 'خدمة Pusher غير مهيأة على الخادم بعد (PUSHER_APP_ID / PUSHER_KEY / PUSHER_SECRET).',
    };
  }

  if (typeof socketId !== 'string' || !/^\d+\.\d+$/.test(socketId.trim())) {
    return { ok: false, status: 400, error: 'معرّف اتصال Pusher (socket_id) غير صالح.' };
  }

  if (typeof channelName !== 'string' || !channelName.trim()) {
    return { ok: false, status: 400, error: 'اسم القناة (channel_name) مطلوب.' };
  }

  const expectedChannel = resolveLiveSyncChannel(auth);
  if (channelName.trim() !== expectedChannel) {
    return { ok: false, status: 403, error: 'غير مصرح بالاشتراك في قناة حساب آخر.' };
  }

  const authResponse = pusher.authorizeChannel(socketId.trim(), expectedChannel);
  return { ok: true, authResponse };
}

function sanitizeJsonRecord(raw: unknown, maxBytes: number): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  try {
    const serialized = JSON.stringify(raw);
    if (!serialized || Buffer.byteLength(serialized, 'utf8') > maxBytes) {
      return null;
    }
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function persistLiveSyncState(accountScope: string, event: LiveSyncStatePayload): Promise<void> {
  lastDbPersistAtByAccount.set(accountScope, Date.now());
  try {
    await db.run(
      `INSERT INTO live_sync_states (account_scope, payload_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(account_scope) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`,
      accountScope,
      JSON.stringify(event),
      event.updatedAt
    );
  } catch (err) {
    console.error('Failed to persist live_sync_states:', err);
  }
}

function buildLiveSyncEvent(auth: LiveSyncAuthScope, rawBody: unknown): {
  accountScope: string;
  channelName: string;
  event: LiveSyncStatePayload;
  pusherPayload: LiveSyncStatePayload;
} {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;

  const rawKind = typeof body.kind === 'string' ? body.kind.trim() : '';
  const kind: 'state' | 'action' | 'ai' =
    rawKind === 'action' ? 'action' : rawKind === 'ai' ? 'ai' : 'state';

  const rawTab = typeof body.activeTab === 'string' ? body.activeTab.trim() : '';
  const activeTab = rawTab && /^[a-zA-Z0-9_-]{1,64}$/.test(rawTab) ? rawTab : 'overview';

  const rawRatio = Number(body.scrollRatio);
  const scrollRatio = Number.isFinite(rawRatio)
    ? Math.round(Math.min(1, Math.max(0, rawRatio)) * 10_000) / 10_000
    : 0;

  const rawVersion = Number(body.dataVersion);
  const dataVersion = Number.isFinite(rawVersion) && rawVersion >= 0 ? Math.trunc(rawVersion) : 0;

  const rawSeq = Number(body.seq);
  const seq = Number.isFinite(rawSeq) && rawSeq >= 0 ? Math.trunc(rawSeq) : 0;

  const rawSenderId = typeof body.senderId === 'string' ? body.senderId.trim().slice(0, 80) : '';
  const senderId = rawSenderId || 'peer';

  const accountScope = resolveLiveSyncAccountKey(auth);
  const channelName = resolveLiveSyncChannel(auth);

  const sanitizedAction = kind === 'action' ? sanitizeJsonRecord(body.action, MAX_EVENT_SUBPAYLOAD_BYTES) : null;
  const sanitizedAiEvent = kind === 'ai' ? sanitizeJsonRecord(body.aiEvent, MAX_EVENT_SUBPAYLOAD_BYTES) : null;
  const sanitizedUpdatedData =
    kind === 'state' ? sanitizeJsonRecord(body.updatedData, MAX_UPDATED_DATA_BYTES) : null;

  const event: LiveSyncStatePayload = {
    senderId,
    seq,
    kind,
    accountScope,
    activeTab,
    scrollRatio,
    dataVersion,
    updatedData: sanitizedUpdatedData,
    ...(sanitizedAction ? { action: sanitizedAction } : {}),
    ...(sanitizedAiEvent ? { aiEvent: sanitizedAiEvent } : {}),
    actorRole: auth.role,
    updatedAt: new Date().toISOString(),
  };

  latestStateByAccount.set(accountScope, event);
  if (latestStateByAccount.size > 500) {
    const firstKey = latestStateByAccount.keys().next().value;
    if (firstKey) latestStateByAccount.delete(firstKey);
  }

  let pusherPayload: LiveSyncStatePayload = event;
  try {
    if (Buffer.byteLength(JSON.stringify(event), 'utf8') > 8_800 && event.updatedData) {
      pusherPayload = { ...event, updatedData: null };
    }
  } catch {
    // Keep original
  }

  return { accountScope, channelName, event, pusherPayload };
}

// Fast-path upstream WebSocket relay: sub-millisecond in-memory WS broadcast + non-blocking DB/Pusher sync
function handleWsLiveSyncRelay(auth: LiveSyncAuthScope, rawBody: unknown, excludeWs: WebSocket): void {
  const prevState = latestStateByAccount.get(resolveLiveSyncAccountKey(auth));
  const { accountScope, channelName, event, pusherPayload } = buildLiveSyncEvent(auth, rawBody);

  // 1) Broadcast instantaneously to all peer WebSocket connections (<1ms)
  broadcastLiveSyncToAccount(accountScope, event, excludeWs);

  // 2) Persist asynchronously only for high-value events, tab shifts, or every >=220ms during rapid scrolling
  const now = Date.now();
  const lastPersist = lastDbPersistAtByAccount.get(accountScope) || 0;
  const tabChanged = !prevState || prevState.activeTab !== event.activeTab;
  if (event.kind !== 'state' || tabChanged || now - lastPersist >= 220) {
    void persistLiveSyncState(accountScope, event);
  }

  // 3) Forward to Pusher asynchronously for cross-edge devices if configured
  const pusher = getPusherClient();
  if (pusher && (event.kind !== 'state' || tabChanged || now - lastPersist >= 90)) {
    void pusher.trigger(channelName, 'live-sync:update', pusherPayload).catch(() => undefined);
  }
}

registerLiveSyncWsRelay(handleWsLiveSyncRelay);

export async function triggerLiveSyncEvent(
  auth: LiveSyncAuthScope,
  rawBody: unknown
): Promise<{
  ok: boolean;
  pusherDelivered: boolean;
  pusherError: string | null;
  wsDelivered: boolean;
  channelName: string;
  event: LiveSyncStatePayload;
}> {
  const { accountScope, channelName, event, pusherPayload } = buildLiveSyncEvent(auth, rawBody);

  // Broadcast immediately via WebSocket in-memory before awaiting network I/O
  broadcastLiveSyncToAccount(accountScope, event);

  let pusherDelivered = false;
  let pusherError: string | null = null;
  const pusher = getPusherClient();

  const [, pusherOutcome] = await Promise.all([
    persistLiveSyncState(accountScope, event),
    (async () => {
      if (!pusher) return { delivered: false, err: null as string | null };
      try {
        const response = await pusher.trigger(channelName, 'live-sync:update', pusherPayload);
        if (response && typeof response.status === 'number' && response.status >= 400) {
          const bodyText = await response.text().catch(() => '');
          const errMsg = `Pusher HTTP ${response.status}${bodyText ? `: ${bodyText.slice(0, 120)}` : ''}`;
          console.error('Pusher trigger non-2xx:', errMsg);
          return { delivered: false, err: errMsg };
        }
        return { delivered: true, err: null as string | null };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Pusher trigger error';
        console.error('Pusher live-sync trigger failed:', err);
        return { delivered: false, err: errMsg };
      }
    })(),
  ]);

  pusherDelivered = pusherOutcome.delivered;
  pusherError = pusherOutcome.err;

  return {
    ok: true,
    pusherDelivered,
    pusherError,
    wsDelivered: true,
    channelName,
    event,
  };
}

export async function getLatestLiveSyncState(auth: LiveSyncAuthScope): Promise<LiveSyncStatePayload | null> {
  const accountScope = resolveLiveSyncAccountKey(auth);
  const cached = latestStateByAccount.get(accountScope) || null;
  // On non-serverless dedicated runtime, in-memory state is authoritative & avoids redundant DB queries
  if (!process.env.VERCEL && cached) {
    return cached;
  }
  try {
    const row = await db.get<{ payload_json: string; updated_at: string }>(
      'SELECT payload_json, updated_at FROM live_sync_states WHERE account_scope = ?',
      accountScope
    );
    if (row?.payload_json) {
      const parsed = JSON.parse(row.payload_json) as LiveSyncStatePayload;
      if (parsed && typeof parsed.activeTab === 'string') {
        if (!cached || (parsed.updatedAt && parsed.updatedAt >= cached.updatedAt)) {
          latestStateByAccount.set(accountScope, parsed);
          return parsed;
        }
      }
    }
  } catch {
    // Fallback to in-memory cache
  }
  return cached;
}
