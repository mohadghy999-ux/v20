import Pusher from 'pusher';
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

function readPusherCredentials(): {
  appId: string;
  key: string;
  secret: string;
  cluster: string;
} {
  const appId = (process.env.PUSHER_APP_ID || '').trim();
  const key = (process.env.PUSHER_KEY || process.env.VITE_PUSHER_KEY || '').trim();
  const secret = (process.env.PUSHER_SECRET || '').trim();
  const cluster = (process.env.PUSHER_CLUSTER || process.env.VITE_PUSHER_CLUSTER || 'eu').trim() || 'eu';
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

export async function triggerLiveSyncEvent(
  auth: LiveSyncAuthScope,
  rawBody: unknown
): Promise<{
  ok: boolean;
  pusherDelivered: boolean;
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

  const rawSenderId = typeof body.senderId === 'string' ? body.senderId.trim().slice(0, 80) : '';
  const senderId = rawSenderId || 'master';

  const accountScope = resolveLiveSyncAccountKey(auth);
  const channelName = resolveLiveSyncChannel(auth);

  const event: LiveSyncStatePayload = {
    senderId,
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

  let pusherDelivered = false;
  const pusher = getPusherClient();
  if (pusher) {
    try {
      await pusher.trigger(channelName, 'live-sync:update', event);
      pusherDelivered = true;
    } catch (err) {
      console.error('Pusher live-sync trigger failed:', err);
    }
  }

  broadcastLiveSyncToAccount(accountScope, event);

  return {
    ok: true,
    pusherDelivered,
    wsDelivered: true,
    channelName,
    event,
  };
}

export function getLatestLiveSyncState(auth: LiveSyncAuthScope): LiveSyncStatePayload | null {
  const accountScope = resolveLiveSyncAccountKey(auth);
  return latestStateByAccount.get(accountScope) || null;
}
