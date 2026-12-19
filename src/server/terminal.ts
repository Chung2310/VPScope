import type { IncomingMessage, Server } from 'node:http';
import { isIP } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { StoredSshConnection } from './database.js';
import { connectSsh } from './ssh.js';
import { logger } from './logger.js';

const MAX_TERMINAL_SESSIONS = 4;
const IDLE_TIMEOUT_MS = 15 * 60_000;
const terminalSockets = new Set<WebSocket>();
interface TerminalAccess { ownerId: string; userId: string }
interface TerminalSession extends TerminalAccess { serverId: string; containerId?: string }
const terminalSessions = new WeakMap<WebSocket, TerminalSession>();

export function closeTerminalSessionsForUser(userId: string): void {
  for (const websocket of terminalSockets) {
    if (terminalSessions.get(websocket)?.userId === userId) websocket.close(1008, 'Workspace permission changed.');
  }
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  const reason = status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : status === 429 ? 'Too Many Requests' : 'Not Found';
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(message)}\r\n\r\n${message}`);
  socket.destroy();
}

function originMatchesRequest(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.origin !== origin) return false;
    const configured = process.env.VPSCOPE_TERMINAL_ORIGINS?.trim() || process.env.VPSCOPE_PUBLIC_ORIGIN?.trim();
    const allowedOrigins = (configured ?? '').split(',').map((value) => value.trim()).filter(Boolean);
    if (allowedOrigins.length) return allowedOrigins.some((allowed) => {
      try { return new URL(allowed).origin === parsed.origin; } catch { return false; }
    });
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (hostname !== 'localhost' && !isIP(hostname)) return false;
    const scheme = request.headers['x-forwarded-proto'] === 'https' ? 'https:' : 'http:';
    return parsed.protocol === scheme && parsed.host === host.toLowerCase();
  } catch {
    return false;
  }
}

function messageText(raw: Buffer | ArrayBuffer | Buffer[]): string {
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

export function attachTerminalWebSocket(
  server: Server,
  authenticate: (request: IncomingMessage) => Promise<TerminalAccess | null>,
  findConnection: (ownerId: string, serverId: string) => Promise<StoredSshConnection | null>,
  containerBelongsToServer: (ownerId: string, serverId: string, containerId: string) => Promise<boolean>,
): () => void {
  const websocketServer = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  websocketServer.on('connection', (websocket) => {
    terminalSockets.add(websocket);
    const session = terminalSessions.get(websocket);
    if (!session) {
      websocket.close(1008, 'Missing VPS identifier.');
      return;
    }
    if (session.containerId) void startContainerLogs(websocket, session.ownerId, session.serverId, session.containerId, findConnection, containerBelongsToServer);
    else void startTerminal(websocket, session.ownerId, session.serverId, findConnection);
  });

  server.on('upgrade', (request, socket, head) => {
    void (async () => {
      let pathname: string;
      try {
        pathname = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`).pathname;
      } catch {
        rejectUpgrade(socket, 404, 'Invalid terminal path.');
        return;
      }
      const terminalMatch = pathname.match(/^\/api\/v1\/servers\/([^/]+)\/terminal$/);
      const logsMatch = pathname.match(/^\/api\/v1\/servers\/([^/]+)\/containers\/([a-f\d]{12,64})\/logs$/i);
      if (!terminalMatch && !logsMatch) {
        rejectUpgrade(socket, 404, 'WebSocket route not found.');
        return;
      }
      if (!originMatchesRequest(request)) {
        logger.warn('terminal.upgrade.origin_rejected');
        rejectUpgrade(socket, 403, 'Terminal connection origin rejected.');
        return;
      }
      const access = await authenticate(request);
      if (!access) {
        logger.warn('terminal.upgrade.access_denied');
        rejectUpgrade(socket, 401, 'Sign in to use the VPScope terminal.');
        return;
      }
      if (terminalSockets.size >= MAX_TERMINAL_SESSIONS) {
        logger.warn('terminal.upgrade.session_limit');
        rejectUpgrade(socket, 429, 'VPScope terminal session limit reached.');
        return;
      }
      let serverId: string;
      try {
        serverId = decodeURIComponent((terminalMatch ?? logsMatch)![1]);
      } catch {
        rejectUpgrade(socket, 404, 'Invalid VPS identifier.');
        return;
      }
      const containerId = logsMatch?.[2];
      if (containerId && !/^[a-f\d]{12,64}$/i.test(containerId)) {
        rejectUpgrade(socket, 404, 'Invalid container identifier.');
        return;
      }
      websocketServer.handleUpgrade(request, socket, head, (websocket) => {
        terminalSessions.set(websocket, { ...access, serverId, ...(containerId ? { containerId } : {}) });
        websocketServer.emit('connection', websocket, request);
      });
    })().catch(() => rejectUpgrade(socket, 500, 'Could not authorize terminal connection.'));
  });

  return () => {
    for (const websocket of terminalSockets) websocket.close(1001, 'VPScope is shutting down.');
    websocketServer.close();
  };
}

async function startTerminal(
  websocket: WebSocket,
  ownerId: string,
  serverId: string,
  findConnection: (ownerId: string, serverId: string) => Promise<StoredSshConnection | null>,
): Promise<void> {
  let sshClient: Awaited<ReturnType<typeof connectSsh>> | null = null;
  let shell: import('ssh2').ClientChannel | null = null;
  let idleTimer: NodeJS.Timeout | undefined;
  let closing = false;

  const send = (message: Record<string, unknown>): void => {
    if (websocket.readyState === WebSocket.OPEN) websocket.send(JSON.stringify(message));
  };
  const cleanup = (): void => {
    if (closing) return;
    closing = true;
    if (idleTimer) clearTimeout(idleTimer);
    shell?.close();
    sshClient?.end();
    terminalSockets.delete(websocket);
  };
  const closeSession = (code: number, reason: string): void => {
    cleanup();
    if (websocket.readyState === WebSocket.OPEN) websocket.close(code, reason.slice(0, 120));
  };
  const touch = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      send({ type: 'error', message: 'Phiên terminal đã đóng sau 15 phút không hoạt động.' });
      closeSession(1000, 'Terminal idle timeout.');
    }, IDLE_TIMEOUT_MS);
    idleTimer.unref();
  };

  websocket.on('message', (raw) => {
    if (!shell || closing) return;
    let input: Record<string, unknown>;
    try {
      input = JSON.parse(messageText(raw)) as Record<string, unknown>;
    } catch {
      closeSession(1008, 'Invalid terminal message.');
      return;
    }
    if (input.type === 'input' && typeof input.data === 'string') {
      if (input.data.length > 16_384) {
        closeSession(1009, 'Terminal input is too large.');
        return;
      }
      shell.write(input.data);
      touch();
    } else if (input.type === 'resize') {
      const cols = Number(input.cols);
      const rows = Number(input.rows);
      if (Number.isInteger(cols) && Number.isInteger(rows)) {
        shell.setWindow(Math.max(5, Math.min(100, rows)), Math.max(20, Math.min(300, cols)), 0, 0);
        touch();
      }
    }
  });
  websocket.once('close', cleanup);
  websocket.once('error', cleanup);

  try {
    const connection = await findConnection(ownerId, serverId);
    if (!connection) throw new Error('Không tìm thấy cấu hình SSH của VPS này.');
    sshClient = await connectSsh(connection);
    if (closing || websocket.readyState !== WebSocket.OPEN) {
      sshClient.end();
      return;
    }
    sshClient.on('error', (error) => {
      send({ type: 'error', message: `Kết nối SSH bị gián đoạn: ${error.message.slice(0, 160)}` });
      closeSession(1011, 'SSH connection error.');
    });
    sshClient.shell({ term: 'xterm-256color', cols: 120, rows: 32 }, (error, channel) => {
      if (error) {
        send({ type: 'error', message: `Không thể mở shell SSH: ${error.message.slice(0, 180)}` });
        closeSession(1011, 'Could not open SSH shell.');
        return;
      }
      if (closing || websocket.readyState !== WebSocket.OPEN) {
        channel.close();
        sshClient?.end();
        return;
      }
      shell = channel;
      const readyMarker = '\x1b]777;VPSCOPE_READY\x07';
      const setupCommand = "if [ -n \"$BASH_VERSION\" ]; then PS1='\\[\\e]777;VPSCOPE_CWD;$(pwd -P)\\a\\]'$PS1; fi; printf '\\033]777;VPSCOPE_READY\\a'";
      let initializing = true;
      let initialOutput = '';
      let initializationTimer: NodeJS.Timeout | undefined;
      const finishInitialization = (output = '') => {
        if (!initializing) return;
        initializing = false;
        if (initializationTimer) clearTimeout(initializationTimer);
        const cwdPrefix = '\x1b]777;VPSCOPE_CWD;';
        const cwdStart = output.indexOf(cwdPrefix);
        const cwdEnd = cwdStart >= 0 ? output.indexOf('\x07', cwdStart + cwdPrefix.length) : -1;
        const cwd = cwdEnd >= 0 ? output.slice(cwdStart + cwdPrefix.length, cwdEnd) : '';
        send({ type: 'ready', ...(cwd.startsWith('/') && !/[\0\r\n]/.test(cwd) ? { cwd } : {}) });
        if (output) send({ type: 'output', data: output });
      };
      channel.on('data', (chunk: Buffer) => {
        touch();
        const output = chunk.toString('utf8');
        if (!initializing) {
          send({ type: 'output', data: output });
          return;
        }
        initialOutput += output;
        const markerIndex = initialOutput.indexOf(readyMarker);
        if (markerIndex >= 0) {
          const prompt = initialOutput.slice(markerIndex + readyMarker.length);
          initialOutput = '';
          finishInitialization(prompt);
          return;
        }
        if (initialOutput.length > 65_536) initialOutput = initialOutput.slice(-4096);
      });
      channel.once('close', (code: number | null) => {
        send({ type: 'exit', code });
        closeSession(1000, 'SSH shell closed.');
      });
      touch();
      initializationTimer = setTimeout(() => finishInitialization(initialOutput), 2500);
      initializationTimer.unref();
      channel.write(`${setupCommand}\r`);
    });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message.slice(0, 240) : 'Không thể mở terminal SSH.' });
    closeSession(1011, 'Could not start SSH terminal.');
  }
}

async function startContainerLogs(
  websocket: WebSocket,
  ownerId: string,
  serverId: string,
  containerId: string,
  findConnection: (ownerId: string, serverId: string) => Promise<StoredSshConnection | null>,
  containerBelongsToServer: (ownerId: string, serverId: string, containerId: string) => Promise<boolean>,
): Promise<void> {
  let sshClient: Awaited<ReturnType<typeof connectSsh>> | null = null;
  let logStream: import('ssh2').ClientChannel | null = null;
  let closing = false;
  const send = (message: Record<string, unknown>): void => {
    if (websocket.readyState === WebSocket.OPEN) websocket.send(JSON.stringify(message));
  };
  const cleanup = (): void => {
    if (closing) return;
    closing = true;
    logStream?.close();
    sshClient?.end();
    terminalSockets.delete(websocket);
  };
  const fail = (message: string): void => {
    send({ type: 'error', message: message.slice(0, 240) });
    cleanup();
    if (websocket.readyState === WebSocket.OPEN) websocket.close(1011, 'Container log stream failed.');
  };
  websocket.once('close', cleanup);
  websocket.once('error', cleanup);

  try {
    const [connection, containerExists] = await Promise.all([
      findConnection(ownerId, serverId),
      containerBelongsToServer(ownerId, serverId, containerId),
    ]);
    if (!connection) throw new Error('Không tìm thấy cấu hình SSH của VPS này.');
    if (!containerExists) throw new Error('Container không còn trong dữ liệu đã đồng bộ của VPS.');
    sshClient = await connectSsh(connection);
    if (closing || websocket.readyState !== WebSocket.OPEN) {
      sshClient.end();
      return;
    }
    sshClient.once('error', (error) => fail(`Kết nối SSH bị gián đoạn: ${error.message}`));
    const command = `docker logs --tail 200 --follow --timestamps ${containerId} 2>&1`;
    sshClient.exec(command, { pty: false }, (error, channel) => {
      if (error) {
        fail(`Không thể đọc log container: ${error.message}`);
        return;
      }
      if (closing || websocket.readyState !== WebSocket.OPEN) {
        channel.close();
        sshClient?.end();
        return;
      }
      logStream = channel;
      channel.on('data', (chunk: Buffer) => {
        if (websocket.bufferedAmount > 1_000_000) {
          fail('Log đến quá nhanh. Đóng cửa sổ và mở lại để tiếp tục theo dõi.');
          return;
        }
        send({ type: 'output', data: chunk.toString('utf8') });
      });
      channel.once('close', (code: number | null) => {
        send({ type: 'exit', code });
        cleanup();
        if (websocket.readyState === WebSocket.OPEN) websocket.close(1000, 'Container log stream closed.');
      });
      send({ type: 'ready' });
    });
  } catch (error) {
    fail(error instanceof Error ? error.message : 'Không thể mở log container.');
  }
}
