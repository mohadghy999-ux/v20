import Pusher from 'pusher';
import { db } from './db.ts';
import { broadcastLiveSyncToAccount } from './realtime.ts';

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
  accountScope: string;
  activeTab: string;
  scrollRatio: number;
  dataVersion: number;
  updatedData: Record<string, unknown> | null;
  actorRole: string;
  updatedAt: string;
}

const MAX_UPDATED_DATA_BYTES = 32_768;
const latestStateByAccount = new Map<string, LiveSyncStatePayload>();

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

function sanitizeUpdatedData(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  try {
    const serialized = JSON.stringify(raw);
    if (!serialized || serialized.length > MAX_UPDATED_DATA_BYTES) {
      return null;
    }
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function persistLiveSyncState(accountScope: string, event: LiveSyncStatePayload): Promise<void> {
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
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;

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
  const senderId = rawSenderId || 'master';

  const accountScope = resolveLiveSyncAccountKey(auth);
  const channelName = resolveLiveSyncChannel(auth);

  const event: LiveSyncStatePayload = {
    senderId,
    seq,
    accountScope,
    activeTab,
    scrollRatio,
    dataVersion,
    updatedData: sanitizeUpdatedData(body.updatedData),
    actorRole: auth.role,
    updatedAt: new Date().toISOString(),
  };

  latestStateByAccount.set(accountScope, event);
  if (latestStateByAccount.size > 500) {
    const firstKey = latestStateByAccount.keys().next().value;
    if (firstKey) latestStateByAccount.delete(firstKey);
  }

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
        const response = await pusher.trigger(channelName, 'live-sync:update', event);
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
  try {
    const row = await db.get<{ payload_json: string; updated_at: string }>(
      'SELECT payload_json, updated_at FROM live_sync_states WHERE account_scope = ?',
      accountScope
    );
    if (row?.payload_json) {
      const parsed = JSON.parse(row.payload_json) as LiveSyncStatePayload;
      if (parsed && typeof parsed.activeTab === 'string') {
        const cached = latestStateByAccount.get(accountScope);
        if (!cached || (parsed.updatedAt && parsed.updatedAt >= cached.updatedAt)) {
          latestStateByAccount.set(accountScope, parsed);
          return parsed;
        }
      }
    }
  } catch {
    // Fallback to in-memory cache
  }
  return latestStateByAccount.get(accountScope) || null;
}
