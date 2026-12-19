import { request } from './api';
import type { ServerRecord } from '../shared/contracts';

type Zone = {id:string; name:string; status:string; name_servers?:string[]};
type DNS = {id:string; name:string; type:string; content:string; proxied?:boolean; ttl:number; priority?:number};
const types = ['A','AAAA','CNAME','TXT','MX','NS'];
const base = '/api/v1/domains';

export function mountDomains(root: HTMLElement, escape: (value: unknown)=>string, servers: ServerRecord[]) {
  let zones: Zone[] = [], records: DNS[] = [], selected = '', connected = false, busy = false;
  let editing: DNS | undefined;
  const button = (action:string, label:string, id='') => `<button type="button" class="button button-secondary ui-press ui-focus" data-domain="${action}" data-key="${escape(id)}">${label}</button>`;
  root.innerHTML = `<header class="domain-heading"><span class="domain-symbol" aria-hidden="true">◎</span><h2>Tên miền</h2></header><p role="status"></p><div data-domain-body></div>`;
  const message = root.querySelector<HTMLElement>('[role=status]')!;
  const body = root.querySelector<HTMLElement>('[data-domain-body]')!;
  const zone = () => zones.find(item=>item.id===selected);
  const endpoint = () => base+'/'+selected+'/records';
  function draw() {
    const connection = `<form class="domain-connect" data-form="connect"><div class="connect-copy"><h3>Kết nối Cloudflare</h3><p>Dùng Account ID và API Token để tải danh sách tên miền của workspace.</p></div><label>Account ID<input name="account" required pattern="[0-9a-fA-F]{32}"></label><label>API Token<input name="token" type="password" required autocomplete="off"></label><p>Dùng token có quyền đọc zone và sửa DNS. Thêm quyền tạo zone nếu cần kết nối tên miền mới.</p><button class="button button-primary ui-press ui-focus">Kết nối</button></form>`;
    if (!connected) {body.innerHTML=connection;return;}
    const current = zone();
    body.innerHTML = `<div class="domain-account"><strong>Cloudflare</strong>${button('reload','Làm mới')}<details><summary>Kết nối</summary>${button('disconnect','Ngắt kết nối')}</details></div>
      <details class="domain-add-zone" ${!current?'open':''}><summary>Thêm tên miền</summary><form data-form="zone"><label>Thêm tên miền đã sở hữu<input name="name" placeholder="example.com" required></label><button class="button button-secondary">Thêm tên miền</button></form></details>
      ${!current ? '<p>Tài khoản này chưa có tên miền.</p>' : `<section class="domain-zone"><label>Tên miền đang quản lý<select data-zones>${zones.map(z=>`<option value="${escape(z.id)}" ${z.id===selected?'selected':''}>${escape(z.name)}</option>`).join('')}</select></label>
      <p class="domain-state"><strong>${current.status==='active'?'Đang hoạt động':current.status==='pending'?'Chờ kích hoạt':escape(current.status)}</strong></p>
      ${current.name_servers?.length ? `<p>Nameserver: <code>${escape(current.name_servers.join(', '))}</code></p>`:''}
      ${current.status==='pending' ? `<p>Cập nhật nameserver tại nhà đăng ký rồi yêu cầu Cloudflare kiểm tra.</p>${button('activate','Kiểm tra kích hoạt')}`:''}
      </section><div class="dns-heading"><h3>Bản ghi DNS</h3>${button('new','Thêm bản ghi')}</div>${records.length ? `<div class="domain-records"><table><thead><tr><th>Loại</th><th>Tên</th><th>Giá trị</th><th>TTL</th><th>Proxy</th><th>Thao tác</th></tr></thead><tbody>${records.map(r=>`<tr><td data-label="Loại"><b class="dns-type">${escape(r.type)}</b></td><td data-label="Tên">${escape(r.name)}</td><td data-label="Giá trị">${escape(r.content)}${r.type==='MX' ? ` (ưu tiên ${escape(r.priority)})` : ''}</td><td data-label="TTL">${r.ttl===1?'Tự động':escape(r.ttl)+' s'}</td><td data-label="Proxy">${r.proxied?'Bật':'Tắt'}</td><td>${types.includes(r.type)?button('edit','Sửa',r.id):''}${button('delete','Xóa',r.id)}</td></tr>`).join('')}</tbody></table></div>`:'<p>Chưa có bản ghi DNS.</p>'}
      <form data-form="record" ${editing?'':'hidden'}><h3>${editing?'Sửa':'Thêm'} bản ghi</h3><label>Loại<select name="type">${types.map(t=>`<option ${editing?.type===t?'selected':''}>${t}</option>`).join('')}</select></label>
      <label>Tên bản ghi<input required name="name" value="${escape(editing?.name??'@')}"></label>
      <label>Giá trị hoặc IP của VPS<input required name="content" list="domain-hosts" value="${escape(editing?.content??'')}"></label><datalist id="domain-hosts">${servers.map(s=>`<option value="${escape(s.hostname)}">${escape(s.name)}</option>`).join('')}</datalist>
      <label>TTL (giây, 1 = tự động)<input type="number" name="ttl" min="1" max="86400" required value="${escape(editing?.ttl??1)}"></label>
      <label data-priority>Ưu tiên MX<input type="number" name="priority" min="0" max="65535" required value="${escape(editing?.priority??10)}"></label>
      <label><input type="checkbox" name="proxied" ${editing?.proxied?'checked':''}> Qua proxy Cloudflare</label><button class="button button-primary ui-press ui-focus">Lưu bản ghi</button>${button('cancel','Hủy')}</form>`}`;
    syncFields();
    const table = body.querySelector('.domain-records');
    if (table) table.insertAdjacentHTML('beforebegin', `<div class="domain-toolbar"><label>Tìm bản ghi<input type="search" data-search placeholder="Tên hoặc giá trị"></label><label>Loại bản ghi<select data-filter><option value="">Tất cả</option>${[...new Set(records.map(r=>r.type))].sort().map(t=>`<option>${escape(t)}</option>`).join('')}</select></label>${button('export','Xuất DNS (JSON)')}</div><p data-count></p>`);
    filterRows();
  }
  function syncFields() {
    const form = body.querySelector<HTMLFormElement>('[data-form=record]');
    if (!form) return;
    const type = form.querySelector<HTMLSelectElement>('[name=type]')!.value;
    const proxy = form.querySelector<HTMLInputElement>('[name=proxied]')!;
    proxy.disabled = !['A','AAAA','CNAME'].includes(type);
    if (proxy.disabled) proxy.checked = false;
    const ttl = form.querySelector<HTMLInputElement>('[name=ttl]')!;
    ttl.disabled = proxy.checked;
    if (proxy.checked) ttl.value = '1';
    const priority = form.querySelector<HTMLInputElement>('[name=priority]')!;
    priority.disabled = type !== 'MX';
    priority.parentElement!.style.display = priority.disabled ? 'none' : '';
  }
  function filterRows() {
    const query = body.querySelector<HTMLInputElement>('[data-search]')?.value.trim().toLowerCase() ?? '';
    const type = body.querySelector<HTMLSelectElement>('[data-filter]')?.value;
    let count = 0;
    body.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((row,i)=>{
      const record = records[i];
      row.hidden = Boolean(type && type !== record.type) || !(record.name+' '+record.content).toLowerCase().includes(query);
      if (!row.hidden) count++;
    });
    const summary = body.querySelector('[data-count]');
    if (summary) summary.textContent = count ? `${count} / ${records.length} bản ghi` : 'Không tìm thấy bản ghi phù hợp.';
  }
  body.oninput = e=>{if ((e.target as Element).matches('[data-search]')) filterRows();};
  async function refresh() {
    const data = await request<{connected:boolean;zones:Zone[]}>(base);
    connected=data.connected;zones=data.zones;
    if (!zone()) selected=zones[0]?.id??'';
    records=selected?(await request<{records:DNS[]}>(endpoint())).records:[];
    editing=undefined; draw();
  }
  async function run(task:()=>Promise<void>) {
    if (busy) return;
    busy=true;body.inert=true;message.textContent='Đang xử lý…';
    try {await task();message.textContent='Đã cập nhật.';}
    catch(error){message.textContent=error instanceof Error?error.message:'Không thể tải dữ liệu.';if (!body.childElementCount) body.innerHTML=button('reload','Thử lại')+button('reset','Cấu hình kết nối');}
    finally{busy=false;body.inert=false;}
  }
  body.onchange=e=>{
    const field=e.target;
    if ((field as Element).matches('[name=proxied],[name=type]')) syncFields();
    if (!(field instanceof HTMLSelectElement)) return;
    if(field.hasAttribute('data-zones')){const next=field.value;field.value=selected;void run(async()=>{const data=await request<{records:DNS[]}>(base+'/'+next+'/records');selected=next;records=data.records;editing=undefined;draw();});}
    if(field.hasAttribute('data-filter')) filterRows();
  };
  body.onclick=e=>{
    const target=(e.target as Element).closest<HTMLButtonElement>('[data-domain]');
    if(!target)return;
    const r=records.find(item=>item.id===target.dataset.key);
    switch(target.dataset.domain){
      case 'export': {
        const snapshot = {zone:zone()?.name, exportedAt:new Date().toISOString(), records};
        const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)], {type:'application/json'}));
        const link = document.createElement('a');
        link.href=url;
        link.download=(zone()?.name??'domain')+'-dns.json';
        link.click();
        window.setTimeout(()=>URL.revokeObjectURL(url),1000);
        break;
      }
      case 'reload':void run(refresh);break;
      case 'activate':void run(async()=>{await request(base+'/'+selected+'/activation',{method:'POST'});await refresh();});break;
      case 'reset':connected=false;draw();break;
      case 'new': { editing=undefined;draw();const form=body.querySelector<HTMLFormElement>('[data-form=record]')!;form.hidden=false;form.querySelector<HTMLInputElement>('[name=name]')?.focus();break; }
      case 'cancel':editing=undefined;draw();body.querySelector<HTMLButtonElement>('[data-domain=new]')?.focus();break;
      case 'edit':editing=r;draw();body.querySelector<HTMLInputElement>('[data-form=record] input[name=name]')?.focus();break;
      case 'delete':if(r && confirm('Xóa bản ghi '+r.type+' '+r.name+' trên Cloudflare?'))void run(async()=>{await request(endpoint()+'/'+r.id,{method:'DELETE'});await refresh();});break;
      case 'disconnect':if(confirm('Ngắt kết nối Cloudflare khỏi workspace?'))void run(async()=>{await request(base+'/connection',{method:'DELETE'});await refresh();});break;
    }
  };
  body.onsubmit=e=>{
    e.preventDefault();e.stopPropagation();
    const form=e.target as HTMLFormElement, values=new FormData(form);
    const isRecord=form.dataset.form==='record';
    const path=isRecord?endpoint()+(editing?'/'+editing.id:''):base+(form.dataset.form==='connect'?'/connection':'');
    void run(async()=>{await request(path,{method:isRecord && editing?'PATCH':'POST',body:JSON.stringify({...Object.fromEntries(values),proxied:values.has('proxied')})});form.reset();await refresh();});
  };
  void run(refresh);
}
