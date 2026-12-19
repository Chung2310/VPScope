import type { VpscopeStore } from './database.js';

type Connection = {account: string; token: string};
type Item = {id: string; name: string; status?: string; name_servers?: string[]; account?: {id: string}; type?: string; content?: string; proxied?: boolean; ttl?: number};
const validId = /^[a-f0-9]{32}$/i;

async function cloud(connection: Connection, path: string, method = 'GET', body?: object) {
  const response = await fetch('https://api.cloudflare.com/client/v4/' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {Authorization: 'Bearer ' + connection.token, 'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json() as {success: boolean; result: Item | Item[]; errors?: {message: string}[]; result_info?: {total_pages: number}};
  if (!response.ok || !result.success) throw new Error(result.errors?.[0]?.message || 'Cloudflare chưa xử lý được yêu cầu.');
  return result;
}
async function list(connection: Connection, path: string) {
  const rows: Item[] = [];
  for (let page = 1; ; page++) {
    const result = await cloud(connection, path + '&per_page=50&page=' + page);
    if (!Array.isArray(result.result)) throw new Error('Phản hồi Cloudflare không hợp lệ.');
    rows.push(...result.result);
    if (page >= (result.result_info?.total_pages ?? 1)) return rows;
  }
}
export async function domainRequest(store: VpscopeStore, owner: string, method: string, path: string, input: Record<string, unknown>) {
  if (path === '/connection' && method === 'DELETE') {
    await store.saveDomainConnection(owner, null);
    return {};
  }
  if (path === '/connection' && method === 'POST') {
    const account = String(input.account ?? '').trim(), token = String(input.token ?? '').trim();
    if (!validId.test(account) || !token || /\s/.test(token)) throw new Error('Kiểm tra Account ID và API Token.');
    await cloud({account,token}, 'zones?account.id=' + account + '&per_page=1');
    await store.saveDomainConnection(owner, {account,token});
    return {};
  }
  const connection = await store.domainConnection(owner);
  if (path === '' && method === 'GET') {
    return {connected: !!connection, zones: connection ? await list(connection, 'zones?account.id=' + connection.account) : []};
  }
  if (!connection) throw new Error('Hãy kết nối Cloudflare trước.');
  if (path === '' && method === 'POST') {
    await cloud(connection, 'zones', 'POST', {account: {id: connection.account}, name: String(input.name ?? '').trim(), type: 'full'});
    return {};
  }
  const match = /^\/([a-f0-9]{32})\/(records|activation)(?:\/([a-f0-9]{32}))?$/.exec(path);
  if (!match) throw new Error('Đường dẫn không hợp lệ.');
  const zone = 'zones/' + match[1];
  const details = (await cloud(connection, zone)).result as Item;
  if (details.account?.id !== connection.account) throw new Error('Tên miền không thuộc tài khoản đã kết nối.');
  if (match[2] === 'activation') {
    if (method !== 'POST' || match[3] || details.status !== 'pending') throw new Error('Chỉ kiểm tra kích hoạt tên miền đang chờ.');
    await cloud(connection, zone + '/activation_check', 'PUT');
    return {};
  }
  const recordId = match[3];
  const endpoint = zone + '/dns_records';
  if (method === 'GET' && !recordId) return {records: await list(connection, endpoint + '?')};
  if (method === 'DELETE' && recordId) await cloud(connection, endpoint + '/' + recordId, method);
  else if ((method === 'POST' && !recordId) || (method === 'PATCH' && recordId)) {
    const type = String(input.type);
    if (!['A','AAAA','CNAME','TXT','MX','NS'].includes(type)) throw new Error('Loại bản ghi chưa được hỗ trợ.');
    const proxied = ['A','AAAA','CNAME'].includes(type) && input.proxied === true;
    const ttl = proxied ? 1 : Number(input.ttl ?? 1);
    if (ttl !== 1 && (!Number.isInteger(ttl) || ttl < 30 || ttl > 86400)) throw new Error('TTL phải là tự động hoặc từ 30 đến 86400 giây.');
    const priority = Number(input.priority);
    if (type === 'MX' && (input.priority == null || String(input.priority).trim() === '' || !Number.isInteger(priority) || priority < 0 || priority > 65535)) throw new Error('Ưu tiên MX phải từ 0 đến 65535.');
    await cloud(connection, endpoint + (recordId ? '/' + recordId : ''), method, {
      type, name: input.name, content: input.content, proxied,
      ...(input.ttl !== undefined || proxied ? {ttl} : {}), ...(type === 'MX' ? {priority} : {}),
    });
  } else throw new Error('Thao tác không hợp lệ.');
  return {};
}
