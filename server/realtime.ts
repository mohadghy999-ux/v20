import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from './db.ts';
import { hashToken, verifySessionToken } from './security.ts';

interface AuthenticatedClient {
  ws: WebSocket;
  kind: 'user' | 'team';
  userId?: number;
  role?: string;
  teamSessionId?: number;
  impersonationStudentId?: number;
  impersonationStudentName?: string;
}

export type LiveSyncWsRelayFn = (
  auth: {
    kind: 'team' | 'user';
    role: 'team' | 'sheikh' | 'teacher' | 'student';
    userId?: number;
    teamSessionId?: number;
    impersonation?: {
      sessionId: number;
      studentId: number;
      studentName: string;
    };
  },
  rawBody: unknown,
  excludeWs: WebSocket
) => void;

const clients = new Set<AuthenticatedClient>();
let liveSyncWsRelay: LiveSyncWsRelayFn | null = null;

export function registerLiveSyncWsRelay(fn: LiveSyncWsRelayFn): void {
  liveSyncWsRelay = fn;
}

function normalizeWsRole(kind: 'team' | 'user', role?: string): 'team' | 'sheikh' | 'teacher' | 'student' {
  if (kind === 'team') return 'team';
  if (role === 'sheikh' || role === 'teacher') return role;
  return 'student';
}

export function setupWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = (request.url || '/').split('?')[0];
    if (pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    const client: AuthenticatedClient = { ws, kind: 'user' };
    let authenticated = false;

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          kind?: string;
          impersonateId?: number | string | null;
          payload?: unknown;
        };

        if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send('{"type":"pong"}');
          }
          return;
        }

        // Ultra-fast full-duplex upstream live-sync event (zero DB auth per event!)
        if (msg.type === 'live-sync:emit') {
          if (!authenticated || !liveSyncWsRelay || !msg.payload) return;
          const role = normalizeWsRole(client.kind, client.role);
          liveSyncWsRelay(
            {
              kind: client.kind,
              role,
              userId: client.userId,
              teamSessionId: client.teamSessionId,
              ...(client.impersonationStudentId
                ? {
                    impersonation: {
                      sessionId: Number(msg.impersonateId) || 0,
                      studentId: client.impersonationStudentId,
                      studentName: client.impersonationStudentName || '',
                    },
                  }
                : {}),
            },
            msg.payload,
            ws
          );
          return;
        }

        if (msg.type === 'auth' && typeof msg.token === 'string' && msg.token.length > 0) {
          const tokenHash = hashToken(msg.token);
          const now = new Date().toISOString();
          const reqImpId = msg.impersonateId ? Number(msg.impersonateId) : 0;

          if (msg.kind === 'team') {
            const teamSession = await db.get<{ id: number; revoked_at: string | null; expires_at: string }>(
              `SELECT id, revoked_at, expires_at FROM team_sessions WHERE token_hash = ?`,
              tokenHash
            );

            let teamAuthed = false;
            if (teamSession) {
              if (!teamSession.revoked_at && teamSession.expires_at > now) {
                client.kind = 'team';
                client.teamSessionId = teamSession.id;
                client.role = 'team';
                teamAuthed = true;
              }
            } else {
              const verified = verifySessionToken(msg.token);
              if (verified && verified.kind === 'team') {
                const access = await db.get<{ is_enabled: number }>('SELECT is_enabled FROM team_access_settings WHERE id = 1');
                if (access?.is_enabled) {
                  client.kind = 'team';
                  client.role = 'team';
                  teamAuthed = true;
                }
              }
            }

            if (teamAuthed) {
              if (Number.isInteger(reqImpId) && reqImpId > 0) {
                const imp = await db.get<{ student_id: number; full_name: string }>(
                  `SELECT imp.student_id, u.full_name
                   FROM team_impersonation_sessions imp
                   JOIN users u ON u.id = imp.student_id
                   WHERE imp.id = ? AND imp.ended_at IS NULL`,
                  reqImpId
                );
                if (imp) {
                  client.impersonationStudentId = imp.student_id;
                  client.impersonationStudentName = imp.full_name;
                }
              } else {
                client.impersonationStudentId = undefined;
                client.impersonationStudentName = undefined;
              }
              authenticated = true;
              clients.add(client);
              ws.send(JSON.stringify({ type: 'auth:ok', role: 'team' }));
              return;
            }
          } else {
            const userSession = await db.get<{
              user_id: number;
              role: string;
              status: string;
              revoked_at: string | null;
              expires_at: string;
            }>(
              `SELECT s.user_id, u.role, u.status, s.revoked_at, s.expires_at
               FROM user_sessions s
               JOIN users u ON u.id = s.user_id
               WHERE s.token_hash = ?`,
              tokenHash
            );

            if (userSession) {
              if (!userSession.revoked_at && userSession.expires_at > now && userSession.status === 'active') {
                client.kind = 'user';
                client.userId = userSession.user_id;
                client.role = userSession.role;
                authenticated = true;
                clients.add(client);
                ws.send(JSON.stringify({ type: 'auth:ok', role: userSession.role, userId: userSession.user_id }));
                return;
              }
            } else {
              const verified = verifySessionToken(msg.token);
              if (verified && verified.kind === 'user' && verified.userId) {
                const userRow = await db.get<{ id: number; role: string; status: string }>(
                  'SELECT id, role, status FROM users WHERE id = ? AND role = ?',
                  verified.userId,
                  verified.role
                );
                if (userRow && userRow.status === 'active') {
                  client.kind = 'user';
                  client.userId = userRow.id;
                  client.role = userRow.role;
                  authenticated = true;
                  clients.add(client);
                  ws.send(JSON.stringify({ type: 'auth:ok', role: userRow.role, userId: userRow.id }));
                  return;
                }
              }
            }
          }
          ws.send(JSON.stringify({ type: 'auth:error', message: 'جلسة غير صالحة' }));
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      if (authenticated) {
        clients.delete(client);
      }
    });

    ws.on('error', () => {
      clients.delete(client);
    });
  });
}

export function broadcastSupportEvent(
  studentId: number,
  eventType: string,
  payload: unknown
): void {
  const data = JSON.stringify({ type: eventType, payload });
  for (const c of clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    const isAuthorized =
      c.kind === 'team' ||
      c.role === 'sheikh' ||
      (c.role === 'student' && c.userId === studentId);
    if (isAuthorized) {
      c.ws.send(data);
    }
  }
}

export function broadcastNotificationToUser(userId: number, notification: unknown): void {
  const data = JSON.stringify({ type: 'notification:new', payload: notification });
  for (const c of clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    if (c.kind === 'user' && c.userId === userId) {
      c.ws.send(data);
    }
  }
}

export function broadcastNotificationToRoles(
  roles: Array<'team' | 'sheikh' | 'teacher' | 'student'>,
  notification: unknown
): void {
  const roleSet = new Set(roles);
  const data = JSON.stringify({ type: 'notification:new', payload: notification });
  for (const c of clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    const clientRole = normalizeWsRole(c.kind, c.role);
    if (roleSet.has(clientRole)) {
      c.ws.send(data);
    }
  }
}

export function broadcastAbsenceExcuseEvent(payload: unknown): void {
  const data = JSON.stringify({ type: 'absence_excuse:new', payload });
  for (const c of clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    const clientRole = normalizeWsRole(c.kind, c.role);
    if (clientRole === 'team' || clientRole === 'sheikh') {
      c.ws.send(data);
    }
  }
}

export function broadcastCommunityEvent(eventType: string, payload: unknown): void {
  const data = JSON.stringify({ type: eventType, payload });
  for (const c of clients) {
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    c.ws.send(data);
  }
}

export function broadcastLiveSyncToAccount(
  accountKey: string,
  payload: unknown,
  excludeWs?: WebSocket
): void {
  const data = JSON.stringify({ type: 'live-sync:update', payload });
  for (const c of clients) {
    if (c.ws === excludeWs) continue;
    if (c.ws.readyState !== WebSocket.OPEN) continue;
    if (accountKey === 'team') {
      if (c.kind === 'team' && !c.impersonationStudentId) {
        c.ws.send(data);
      }
      continue;
    }
    if (accountKey.startsWith('team_imp_')) {
      const targetStudentId = Number(accountKey.slice(9));
      if (
        c.kind === 'team' &&
        Number.isFinite(targetStudentId) &&
        c.impersonationStudentId === targetStudentId
      ) {
        c.ws.send(data);
      }
      continue;
    }
    if (accountKey.startsWith('user_')) {
      const targetUserId = Number(accountKey.slice(5));
      if (c.kind === 'user' && Number.isFinite(targetUserId) && c.userId === targetUserId) {
        c.ws.send(data);
      }
    }
  }
}
