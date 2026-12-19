import { createServer } from 'node:http';
import { connectStore } from './database.js';
import { attachTerminalWebSocket } from './terminal.js';
import { readSessionCookie, hashSessionToken } from './auth.js';
import { closeWorkspaceEventClients, createHttpHandler, publishWorkspaceUpdate } from './http.js';
import { logger } from './logger.js';
import { startBackgroundWorkers } from './workers.js';

const port = Number(process.env.VPSCOPE_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('VPSCOPE_PORT must be an integer between 1 and 65535.');
}

const store = await connectStore();
const workers = startBackgroundWorkers(store, publishWorkspaceUpdate);
const server = createServer(createHttpHandler(store));
const closeTerminalSessions = attachTerminalWebSocket(
  server,
  async (request) => {
    const token = readSessionCookie(request.headers.cookie);
    if (!token) return null;
    const user = await store.sessionUser(hashSessionToken(token));
    if (!user) return null;
    const workspace = await store.workspaceContext(user.id);
    return workspace.role === 'viewer' ? null : { ownerId: workspace.ownerId, userId: user.id };
  },
  (ownerId, serverId) => store.sshConnection(ownerId, serverId),
  (ownerId, serverId, containerId) => store.containerBelongsToServer(ownerId, serverId, containerId),
);

server.on('error', (error) => {
  logger.error('api.listen.failed', error, { port });
  process.exitCode = 1;
  void (async () => {
    await workers.close();
    closeTerminalSessions();
    closeWorkspaceEventClients();
    await store.close();
  })().catch((shutdownError) => logger.error('api.shutdown.failed', shutdownError));
});

const address = process.env.VPSCOPE_BIND_ADDRESS || '127.0.0.1';
server.listen(port, address, () => {
  logger.info('api.started', { address, port });
});

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  await workers.close();
  closeTerminalSessions();
  closeWorkspaceEventClients();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  await store.close();
  logger.info('api.stopped');
}

process.once('SIGINT', () => { void shutdown().catch((error) => { logger.error('api.shutdown.failed', error); process.exitCode = 1; }); });
process.once('SIGTERM', () => { void shutdown().catch((error) => { logger.error('api.shutdown.failed', error); process.exitCode = 1; }); });
