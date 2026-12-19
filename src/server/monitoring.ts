import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from 'node:dns';
import { isIPv4, isIPv6 } from 'node:net';
import * as http from 'node:http';
import * as https from 'node:https';
import type { ContainerRecord, MonitorRecord, MonitorResultRecord } from '../shared/contracts.js';

export type MonitorCheck = Pick<MonitorResultRecord, 'status' | 'responseTime' | 'errorMessage'>;

interface TcpTarget {
  hostname: string;
  port: number;
}

function parseTcpTarget(value: string): TcpTarget | null {
  const bracketedIpv6 = value.match(/^\[([0-9a-f:]+)\]:(\d{1,5})$/i);
  const hostPort = bracketedIpv6 ?? value.match(/^([^:[\]]+):(\d{1,5})$/);
  if (!hostPort) return null;
  const hostname = hostPort[1];
  const port = Number(hostPort[2]);
  if (!hostname || port < 1 || port > 65535 || !Number.isInteger(port)) return null;
  return { hostname, port };
}

function validHostname(value: string): boolean {
  if (isIPv4(value) || isIPv6(value)) return true;
  if (value.length > 253 || value.endsWith('.')) return false;
  return value.split('.').every((label) => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label));
}

export function validateMonitorTarget(type: string, target: string): void {
  if (type === 'http') {
    let parsed: URL;
    try { parsed = new URL(target); } catch { throw new Error('Nhập URL HTTP hoặc HTTPS hợp lệ.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !validHostname(parsed.hostname.replace(/^\[|\]$/g, ''))
      || parsed.username || parsed.password || parsed.port === '0') {
      throw new Error('URL cần dùng HTTP/HTTPS, hostname hợp lệ và không chứa thông tin đăng nhập.');
    }
    return;
  }
  if (type === 'tcp') {
    const parsed = parseTcpTarget(target);
    if (!parsed || !validHostname(parsed.hostname)) throw new Error('Nhập hostname:cổng hoặc [IPv6]:cổng hợp lệ.');
    return;
  }
  if (type === 'container') {
    if (!target || target.length > 200 || /[\0\r\n/]/.test(target)) throw new Error('Nhập tên hoặc ID container hợp lệ.');
    return;
  }
  throw new Error('Loại giám sát không được hỗ trợ.');
}

function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) {
    const [a, b, c] = address.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2))) return false;
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (!isIPv6(address)) return false;
  const normalized = address.toLowerCase();
  if (normalized === '::' || normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd')
    || /^fe[89ab]/.test(normalized) || normalized.startsWith('ff') || normalized.startsWith('2001:db8:')) return false;
  if (normalized.startsWith('::ffff:')) return false;
  return true;
}

async function resolvePublicAddress(hostname: string): Promise<LookupAddress> {
  const family = isIPv4(hostname) ? 4 : isIPv6(hostname) ? 6 : 0;
  const addresses = family
    ? [{ address: hostname, family }]
    : await new Promise<LookupAddress[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DNS lookup timeout.')), 5000);
      dnsLookup(hostname, { all: true, verbatim: true }, (error, result) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(result);
      });
    });
  if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error('Địa chỉ giám sát trỏ tới mạng nội bộ hoặc địa chỉ đặc biệt nên bị từ chối.');
  }
  return addresses[0];
}

function pinnedLookup(address: LookupAddress): NonNullable<http.RequestOptions['lookup']> {
  return ((_hostname: string, options: LookupOptions, callback: (error: NodeJS.ErrnoException | null, result: string | LookupAddress[], family?: number) => void) => {
    if (options.all) callback(null, [address]);
    else callback(null, address.address, address.family);
  }) as NonNullable<http.RequestOptions['lookup']>;
}

function checkHttpTarget(target: string): Promise<MonitorCheck> {
  return new Promise(async (resolve) => {
    const startedAt = Date.now();
    let url: URL;
    try {
      validateMonitorTarget('http', target);
      url = new URL(target);
      const hostname = url.hostname.replace(/^\[|\]$/g, '');
      const pinnedAddress = await resolvePublicAddress(hostname);
      const transport = url.protocol === 'https:' ? https : http;
      const request = transport.request({
        hostname: pinnedAddress.address,
        family: pinnedAddress.family,
        port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { host: url.host, 'user-agent': 'VPScope-Monitor/1.0', accept: '*/*' },
        ...(url.protocol === 'https:' ? { servername: hostname } : {}),
        lookup: pinnedLookup(pinnedAddress),
        agent: false,
      }, (response) => {
        const statusCode = response.statusCode ?? 0;
        response.destroy();
        resolve({
          status: statusCode >= 200 && statusCode < 400 ? 'up' : 'failing',
          responseTime: Date.now() - startedAt,
          errorMessage: statusCode >= 200 && statusCode < 400 ? null : `HTTP ${statusCode || 'không xác định'}`,
        });
      });
      request.setTimeout(10_000, () => request.destroy(new Error('Hết thời gian chờ HTTP.')));
      request.once('error', (error) => resolve({ status: 'failing', responseTime: Date.now() - startedAt, errorMessage: error.message.slice(0, 300) }));
      request.end();
    } catch (error) {
      resolve({ status: 'failing', responseTime: Date.now() - startedAt, errorMessage: error instanceof Error ? error.message.slice(0, 300) : 'Không thể kiểm tra HTTP.' });
    }
  });
}

function checkTcpTarget(target: string): Promise<MonitorCheck> {
  return new Promise(async (resolve) => {
    const startedAt = Date.now();
    let socket: ReturnType<typeof import('node:net').createConnection> | undefined;
    try {
      validateMonitorTarget('tcp', target);
      const parsed = parseTcpTarget(target)!;
      const address = await resolvePublicAddress(parsed.hostname);
      const net = await import('node:net');
      socket = net.createConnection({ host: address.address, family: address.family, port: parsed.port });
      const finish = (result: MonitorCheck) => {
        socket?.destroy();
        resolve(result);
      };
      socket.setTimeout(10_000, () => finish({ status: 'failing', responseTime: Date.now() - startedAt, errorMessage: 'Hết thời gian chờ TCP.' }));
      socket.once('connect', () => finish({ status: 'up', responseTime: Date.now() - startedAt, errorMessage: null }));
      socket.once('error', (error) => finish({ status: 'failing', responseTime: Date.now() - startedAt, errorMessage: error.message.slice(0, 300) }));
    } catch (error) {
      socket?.destroy();
      resolve({ status: 'failing', responseTime: Date.now() - startedAt, errorMessage: error instanceof Error ? error.message.slice(0, 300) : 'Không thể kiểm tra TCP.' });
    }
  });
}

function checkContainerTarget(target: string, containers: ContainerRecord[]): MonitorCheck {
  const matches = containers.filter((container) => container.dockerId === target || container.id === target || container.name === target);
  if (matches.length !== 1) return {
    status: 'failing', responseTime: 0, errorMessage: matches.length ? 'Tên container khớp nhiều VPS; hãy dùng container ID.' : 'Không tìm thấy container trong snapshot VPS.',
  };
  const container = matches[0];
  const unhealthy = container.health === 'unhealthy';
  const running = container.status === 'running';
  return {
    status: running && !unhealthy ? 'up' : 'failing',
    responseTime: 0,
    errorMessage: running ? (unhealthy ? 'Healthcheck container báo unhealthy.' : null) : `Container đang ở trạng thái ${container.status}.`,
  };
}

export async function runMonitorCheck(monitor: MonitorRecord, containers: ContainerRecord[] = []): Promise<MonitorCheck> {
  if (monitor.type === 'http') return checkHttpTarget(monitor.target);
  if (monitor.type === 'tcp') return checkTcpTarget(monitor.target);
  if (monitor.type === 'container') return checkContainerTarget(monitor.target, containers);
  return { status: 'failing', responseTime: null, errorMessage: 'Loại giám sát chưa được hỗ trợ.' };
}
