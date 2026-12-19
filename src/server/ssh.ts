import { createHash } from 'node:crypto';
import { Client } from 'ssh2';
import { lookup as resolveHost } from 'node:dns/promises';
import { createConnection, isIPv4, isIPv6, type Socket } from 'node:net';
import type { InfrastructureSnapshot, ContainerRecord, NetworkRecord, PortRecord, SshServerInput } from '../shared/contracts.js';

export interface SshTarget {
  host: string;
  port: number;
  username: string;
  privateKey: string;
  passphrase?: string;
  hostFingerprint: string;
}

export interface SshCollection {
  snapshot: InfrastructureSnapshot;
  containersAvailable: boolean;
  warning?: string;
}

function fingerprint(key: Buffer): string {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

export function validateSshTarget(input: Pick<SshTarget, 'host' | 'port' | 'username'>): void {
  const host = input.host.trim();
  if (!host || host.length > 253 || /[\s/@\\]/.test(host) || host.startsWith('-')) {
    throw new Error('Host phải là hostname hoặc địa chỉ IP hợp lệ.');
  }
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    throw new Error('SSH port phải nằm trong khoảng 1–65535.');
  }
  if (!/^[a-z_][a-z0-9_-]{0,31}$/i.test(input.username)) {
    throw new Error('SSH user không hợp lệ.');
  }
}

function sshAddressAllowed(address: string): boolean {
  const allowPrivate = process.env.VPSCOPE_ALLOW_PRIVATE_SSH_TARGETS?.trim().toLowerCase() === 'true';
  if (isIPv4(address)) {
    const [a, b, c] = address.split('.').map(Number);
    if (a === 0 || a === 127 || (a === 169 && b === 254) || a >= 224) return false;
    const privateAddress = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
    const specialAddress = (a === 100 && b >= 64 && b <= 127)
      || (a === 192 && b === 0 && (c === 0 || c === 2))
      || (a === 198 && (b === 18 || b === 19 || b === 51))
      || (a === 203 && b === 0 && c === 113);
    return !specialAddress && (!privateAddress || allowPrivate);
  }
  if (!isIPv6(address)) return false;
  const normalized = address.toLowerCase();
  if (normalized === '::' || normalized === '::1' || normalized.startsWith('::ffff:') || /^fe[89ab]/.test(normalized)
    || normalized.startsWith('ff') || normalized.startsWith('2001:db8:')) return false;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return allowPrivate;
  return true;
}

async function openPinnedSshSocket(host: string, port: number): Promise<Socket> {
  const hostname = host.replace(/^\[|\]$/g, '');
  const family = isIPv4(hostname) ? 4 : isIPv6(hostname) ? 6 : 0;
  const addresses = family ? [{ address: hostname, family }] : await new Promise<Array<{ address: string; family: number }>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Hết thời gian tra cứu DNS cho VPS.')), 5000);
    timer.unref();
    void resolveHost(hostname, { all: true, verbatim: true }).then((result) => {
      clearTimeout(timer);
      resolve(result);
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  if (!addresses.length || addresses.some((entry) => !sshAddressAllowed(entry.address))) {
    throw new Error('Địa chỉ VPS trỏ tới loopback, link-local hoặc mạng nội bộ. Hãy dùng IP công khai hoặc bật VPSCOPE_ALLOW_PRIVATE_SSH_TARGETS cho mạng riêng tin cậy.');
  }
  const address = addresses[0];
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: address.address, family: address.family, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Hết thời gian kết nối tới SSH của VPS.'));
    }, 10_000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(new Error(`Không thể mở kết nối SSH: ${error.message.slice(0, 160)}`));
    });
  });
}

export async function previewSshFingerprint(host: string, port: number): Promise<string> {
  validateSshTarget({ host, port, username: 'vpscope-check' });
  const socket = await openPinnedSshSocket(host, port);
  return new Promise((resolve, reject) => {
    const client = new Client();
    let presentedFingerprint = '';
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end();
      socket.destroy();
      if (presentedFingerprint) resolve(presentedFingerprint);
      else reject(error ?? new Error('Không đọc được fingerprint SSH của VPS.'));
    };
    const timer = setTimeout(() => finish(new Error('Hết thời gian chờ kết nối SSH.')), 12_000);
    client.once('error', (error) => finish(error));
    client.once('close', () => finish());
    client.connect({
      host: host.trim(),
      port,
      username: 'vpscope-fingerprint-check',
      sock: socket,
      readyTimeout: 10_000,
      hostVerifier: (key: Buffer) => {
        presentedFingerprint = fingerprint(key);
        return false;
      },
      authHandler: ['none'],
    });
  });
}

export async function connectSsh(target: SshTarget): Promise<Client> {
  validateSshTarget(target);
  if (target.privateKey.length > 64 * 1024) throw new Error('SSH key vượt quá giới hạn 64 KB.');
  if (!/^SHA256:[A-Za-z0-9+/]{20,}=?$/.test(target.hostFingerprint)) {
    throw new Error('Fingerprint SSH không hợp lệ.');
  }
  const socket = await openPinnedSshSocket(target.host, target.port);
  return new Promise((resolve, reject) => {
    const client = new Client();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      client.end();
      reject(new Error('Hết thời gian chờ xác thực SSH.'));
    }, 15_000);
    client.once('ready', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(client);
    });
    client.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.end();
      reject(new Error(`Không thể kết nối SSH: ${error.message.slice(0, 180)}`));
    });
    client.connect({
      host: target.host,
      port: target.port,
      username: target.username,
      sock: socket,
      privateKey: target.privateKey,
      ...(target.passphrase ? { passphrase: target.passphrase } : {}),
      hostVerifier: (key: Buffer) => fingerprint(key) === target.hostFingerprint,
      readyTimeout: 12_000,
      keepaliveInterval: 5000,
      keepaliveCountMax: 2,
      authHandler: ['publickey'],
    });
  });
}

function execute(client: Client, command: string, timeoutMs = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = '';
    let errorOutput = '';
    let finished = false;
    let stream: import('ssh2').ClientChannel | undefined;
    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      stream?.close();
      reject(new Error('Lệnh đọc dữ liệu qua SSH đã hết thời gian chờ.'));
    }, timeoutMs);
    client.exec(command, { pty: false }, (error, channel) => {
      if (error) {
        clearTimeout(timer);
        finished = true;
        reject(error);
        return;
      }
      stream = channel;
      channel.on('data', (chunk: Buffer) => {
        output += chunk.toString('utf8');
        if (output.length + errorOutput.length > 2 * 1024 * 1024 && !finished) {
          finished = true;
          clearTimeout(timer);
          channel.close();
          reject(new Error('Dữ liệu trả về qua SSH vượt quá 2 MB.'));
        }
      });
      channel.stderr.on('data', (chunk: Buffer) => {
        errorOutput = (errorOutput + chunk.toString('utf8')).slice(0, 4096);
      });
      channel.once('close', (code: number | null) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (code !== 0) reject(new Error(errorOutput.trim().slice(0, 240) || `Lệnh từ xa kết thúc với mã ${code ?? 'không xác định'}.`));
        else resolve(output.trim());
      });
    });
  });
}

export async function removeDockerResourceOverSsh(
  target: SshTarget,
  kind: 'container' | 'network',
  dockerId: string,
): Promise<void> {
  if (!/^[a-f\d]{12,64}$/i.test(dockerId)) throw new Error('Docker ID không hợp lệ.');
  const command = kind === 'container' ? `docker rm --force ${dockerId}` : `docker network rm ${dockerId}`;
  const client = await connectSsh(target);
  try {
    await execute(client, command, 30_000);
  } finally {
    client.end();
  }
}

function parseKeyValueOutput(value: string): Record<string, string> {
  return Object.fromEntries(value.split(/\r?\n/).flatMap((line) => {
    const separator = line.indexOf('|');
    return separator < 0 ? [] : [[line.slice(0, separator), line.slice(separator + 1)]];
  }));
}

function readCpuCounters(value: string): { idle: number; total: number } {
  const fields = value.trim().split(/\s+/);
  const values = (fields[0] === 'cpu' ? fields.slice(1) : fields).map(Number);
  return {
    idle: (values[3] ?? 0) + (values[4] ?? 0),
    total: values.reduce((sum, item) => sum + (Number.isFinite(item) ? item : 0), 0),
  };
}

function numberOrZero(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function formatUptime(startedAt: string): string {
  const time = Date.parse(startedAt);
  if (!Number.isFinite(time) || time < 1) return '—';
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function portScope(address: string): PortRecord['bindingScope'] {
  if (!address || address === '0.0.0.0' || address === '::') return 'All interfaces';
  if (address === '::1' || address.startsWith('127.')) return 'Loopback only';
  const secondOctet = isIPv4(address) ? Number(address.split('.')[1]) : -1;
  const privateV4 = isIPv4(address) && (address.startsWith('10.') || address.startsWith('192.168.')
    || (address.startsWith('172.') && secondOctet >= 16 && secondOctet <= 31) || address.startsWith('169.254.'));
  const privateV6 = isIPv6(address) && /^(fc|fd|fe[89ab])/i.test(address);
  if (privateV4 || privateV6) return 'Private address';
  return 'Specific address';
}

function parseMemoryUsage(value: string): string {
  const raw = value.split('/')[0]?.trim() ?? '';
  return raw || '0 B';
}

function parseDockerHealth(status: string, containerState: string): string | undefined {
  const match = status.match(/\((?:health:\s*)?(healthy|unhealthy|starting)\)/i);
  if (match?.[1]) return match[1].toLowerCase();
  if (containerState.toLowerCase() === 'running') return 'not-configured';
  return undefined;
}

function parseDockerSnapshot(output: {
  containers: string;
  inspect: string;
  stats: string;
  networks: string;
}): Pick<InfrastructureSnapshot, 'containers' | 'ports' | 'networks'> {
  const inspectById = new Map<string, string[]>();
  for (const line of output.inspect.split(/\r?\n/).filter(Boolean)) {
    const [id, restarts, status, networkMode, startedAt] = line.split('|');
    if (id) inspectById.set(id, [restarts ?? '0', status ?? 'unknown', networkMode ?? 'default', startedAt ?? '']);
  }
  const statsByName = new Map<string, { cpu: number; memory: string }>();
  for (const line of output.stats.split(/\r?\n/).filter(Boolean)) {
    const [name, cpuText, memoryText] = line.split('|');
    if (!name) continue;
    statsByName.set(name, { cpu: numberOrZero((cpuText ?? '').replace('%', '')), memory: parseMemoryUsage(memoryText ?? '') });
  }
  const containers: ContainerRecord[] = [];
  const ports: PortRecord[] = [];
  for (const line of output.containers.split(/\r?\n/).filter(Boolean).slice(0, 500)) {
    const [id, name, image, state, dockerStatus, networkText, portsText] = line.split('|');
    if (!id || !name) continue;
    const [restarts = '0', inspectStatus = state ?? 'unknown', networkMode = 'default', startedAt = ''] = inspectById.get(id) ?? [];
    const health = parseDockerHealth(dockerStatus ?? '', state ?? '') ?? 'unavailable';
    const stats = statsByName.get(name) ?? { cpu: 0, memory: '0 B' };
    const networks = (networkText ?? '').split(',').filter(Boolean).slice(0, 100);
    containers.push({
      id,
      dockerId: id,
      serverId: '',
      serverName: '',
      name: name.slice(0, 200),
      image: (image ?? '').slice(0, 300),
      status: (inspectStatus || state || 'unknown').toLowerCase(),
      health: health || 'unavailable',
      cpu: stats.cpu,
      memory: stats.memory,
      restarts: numberOrZero(restarts),
      networks,
      uptime: formatUptime(startedAt),
      networkMode,
    });
    for (const mapping of (portsText ?? '').split(',').map((part) => part.trim())) {
      const match = mapping.match(/^(.*):(\d+)->(\d+)\/(tcp|udp)$/i);
      if (!match) continue;
      const binding = match[1].replace(/^\[|\]$/g, '') || '0.0.0.0';
      const hostPort = Number(match[2]);
      const containerPort = Number(match[3]);
      if (!Number.isInteger(hostPort) || !Number.isInteger(containerPort)) continue;
      ports.push({
        id: `${id}:${binding}:${hostPort}:${match[4].toLowerCase()}`,
        serverId: '',
        serverName: '',
        hostPort,
        containerPort,
        protocol: match[4].toUpperCase(),
        binding,
        bindingScope: portScope(binding),
        container: name,
        source: 'Docker publish',
      });
    }
  }
  const networks: NetworkRecord[] = output.networks.split(/\r?\n/).filter(Boolean).flatMap((line) => {
    const [id, name, driver, internal, subnet, members] = line.split('|');
    if (!id || !name) return [];
    return [{
      id, networkId: id, serverId: '', serverName: '', name, driver: driver || 'unknown',
      subnet: subnet?.trim() || '—', containers: (members ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 500),
      internal: internal === 'true',
    }];
  }).slice(0, 500);
  return { containers, ports: ports.slice(0, 2000), networks };
}

export async function collectOverSsh(input: SshServerInput): Promise<SshCollection> {
  const client = await connectSsh(input);
  try {
    const systemOutput = await execute(client, [
      'set -eu',
      "printf 'hostname|'; hostname",
      "printf 'os|'; . /etc/os-release 2>/dev/null || true; printf '%s\\n' \"${PRETTY_NAME:-Linux}\"",
      "printf 'kernel|'; uname -r",
      "printf 'cores|'; getconf _NPROCESSORS_ONLN 2>/dev/null || nproc 2>/dev/null || printf '1\\n'",
      "printf 'memory|'; awk '/MemTotal/ {t=$2} /MemAvailable/ {a=$2} END {printf \"%.0f|%.0f\\n\", t*1024, (t-a)*1024}' /proc/meminfo",
      "printf 'disk|'; df -Pk / | awk 'NR==2 {printf \"%.0f|%.0f\\n\", $2*1024, ($2-$4)*1024}'",
    ].join('; '));
    const firstCpu = await execute(client, "awk '/^cpu / {for (i=2;i<=NF;i++) printf \"%s \", $i; printf \"\\n\"}' /proc/stat");
    await new Promise((resolve) => setTimeout(resolve, 200));
    const secondCpu = await execute(client, "awk '/^cpu / {for (i=2;i<=NF;i++) printf \"%s \", $i; printf \"\\n\"}' /proc/stat");
    const system = parseKeyValueOutput(systemOutput);
    const memory = (system.memory ?? '').split('|');
    const disk = (system.disk ?? '').split('|');
    const before = readCpuCounters(firstCpu);
    const after = readCpuCounters(secondCpu);
    const totalDelta = after.total - before.total;
    const cpu = totalDelta > 0 ? Math.round((1 - (after.idle - before.idle) / totalDelta) * 1000) / 10 : 0;

    const dockerOutput = { containers: '', inspect: '', stats: '', networks: '' };
    const dockerWarnings: string[] = [];
    let containersAvailable = false;
    const dockerCommands = {
      containers: "docker ps -a --no-trunc --format '{{.ID}}|{{.Names}}|{{.Image}}|{{.State}}|{{.Status}}|{{.Networks}}|{{.Ports}}'",
      inspect: "docker ps -aq --no-trunc | xargs -r docker inspect --format '{{.Id}}|{{.RestartCount}}|{{.State.Status}}|{{.HostConfig.NetworkMode}}|{{.State.StartedAt}}'",
      stats: "docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}'",
      networks: "docker network ls -q | xargs -r docker network inspect --format '{{.Id}}|{{.Name}}|{{.Driver}}|{{.Internal}}|{{range .IPAM.Config}}{{.Subnet}} {{end}}|{{range $id, $c := .Containers}}{{$c.Name}} {{end}}'",
    };
    try {
      dockerOutput.containers = await execute(client, dockerCommands.containers);
      containersAvailable = true;
    } catch (error) {
      dockerWarnings.push(`Không đọc được danh sách container. Kiểm tra Docker đã chạy và SSH user có quyền Docker. ${error instanceof Error ? error.message.slice(0, 140) : ''}`.trim());
    }
    if (dockerOutput.containers) {
      for (const key of ['inspect', 'stats'] as const) {
        try {
          dockerOutput[key] = await execute(client, dockerCommands[key]);
        } catch (error) {
          dockerWarnings.push(`Không đọc được ${key === 'inspect' ? 'chi tiết container' : 'tài nguyên container'}. ${error instanceof Error ? error.message.slice(0, 140) : ''}`.trim());
        }
      }
    }
    try {
      dockerOutput.networks = await execute(client, dockerCommands.networks);
    } catch (error) {
      dockerWarnings.push(`Không đọc được Docker networks. ${error instanceof Error ? error.message.slice(0, 140) : ''}`.trim());
    }
    const warning = dockerWarnings.length ? dockerWarnings.join(' ').slice(0, 300) : undefined;
    const docker = parseDockerSnapshot(dockerOutput);
    return {
      snapshot: {
        collectorVersion: 'ssh-poll/0.1.0',
        capturedAt: new Date().toISOString(),
        system: {
          hostname: (system.hostname || input.host).slice(0, 180),
          os: (system.os || 'Linux').replace(/^['"]|['"]$/g, '').slice(0, 120),
          kernelVersion: (system.kernel || 'unknown').slice(0, 120),
          cpuCores: Math.max(1, Math.floor(numberOrZero(system.cores))),
          cpu: Math.max(0, Math.min(100, cpu)),
          memoryTotal: numberOrZero(memory[0]),
          memoryUsed: numberOrZero(memory[1]),
          diskTotal: numberOrZero(disk[0]),
          diskUsed: numberOrZero(disk[1]),
        },
        ...docker,
      },
      containersAvailable,
      ...(warning ? { warning } : {}),
    };
  } finally {
    client.end();
  }
}
