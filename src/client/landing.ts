import { incidentTrace, sampleSurface } from './landing-traces';


const names = {signal: 'Trạm giám sát', pulse: 'Nhật ký sự cố', telemetry: 'Máy đo tải'} as const;
type Design = keyof typeof names;
function currentDesign(): Design {
  const key = new URLSearchParams(location.search).get('design');
  return key === 'pulse' || key === 'telemetry' ? key : 'signal';
}
const signup = '<a class="studio-action ui-press ui-focus" href="/dashboard?auth=register">Theo dõi VPS miễn phí ↗</a>';
const trigger = (label: string) => `<button type="button" class="studio-trigger ui-press ui-focus" data-demo>${label} ↻</button>`;
const metrics = ['CPU','RAM','Ổ đĩa'];
const samples = [[24,61,72],[38,64,72],[19,58,73]];
function rack() {
  return `<section class="studio-hero rack"><div class="rack-intro"><h1>Phòng máy<br>trong tầm mắt.</h1><div><p>Theo dõi tài nguyên VPS, container và dịch vụ từ một snapshot SSH mỗi 10 giây.</p>${signup}</div></div><div class="rack-frame"><div class="rack-landscape">${sampleSurface('rack', wave)}</div><div class="rack-head"><b>production-01</b><small>Snapshot minh họa</small></div>${metrics.map((m,i)=>`<div class="rack-unit"><span>${m}</span><i><b style="--reading:${samples[0][i]}%"></b></i><strong>${samples[0][i]}%</strong></div>`).join('')}<div class="rack-foot"><span data-time>10:00:00</span>${trigger('Lấy mẫu tiếp')}</div></div></section>`;
}
const events = [['10:04','Mất phản hồi','Kiểm tra HTTPS hết thời gian chờ.'],['10:05','Mở sự cố','VPScope ghi nhận lỗi và gửi cảnh báo.'],['10:08','Đã phục hồi','Dịch vụ phản hồi lại. VPScope tự đóng sự cố.']];
function journal() {
  return `<section class="studio-hero journal"><aside><b>VPScope / Sự cố</b><span>Nhật ký minh họa</span></aside><article><h1>Bốn phút<br><em>gián đoạn.</em></h1><p>Từ lần kiểm tra thất bại đến lúc phục hồi, mỗi thay đổi đều có dấu thời gian.</p>${signup}</article><div class="journal-log">${incidentTrace}${events.map(([time,title,desc],i)=>`<div class="log-entry" data-active="${i===0}"><time>${time}</time><div><h2>${title}</h2><p>${desc}</p></div></div>`).join('')}${trigger('Sự kiện tiếp theo')}</div></section>`;
}
const wave = Array.from({length:64},(_,i)=> Math.round(24+Math.abs(Math.sin(i*.36)*14)+Math.exp(-((i-40)**2)/26)*53));
function scope() {
  return `<section class="studio-hero instrument"><header><h1>Đọc nhịp tải<br>của máy chủ.</h1><div><p>Chạm vào một thời điểm để xem CPU thay đổi giữa các lần lấy mẫu.</p>${signup}</div></header><div class="meter"><div class="waterfall">${sampleSurface('waterfall', wave)}</div><div class="meter-face"><span>Tải CPU</span><output>${wave[0]}%</output><small>Dữ liệu minh họa</small></div><div class="plot"><div class="plot-scale" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div><div class="wave" aria-hidden="true">${wave.map((v,i)=>`<i style="--amp:${v}%;--delay:${i*12}ms"></i>`).join('')}</div><label>Thời điểm <b data-time>10:00:00</b><input aria-label="Thời điểm lấy mẫu CPU" type="range" min="0" max="63" value="0"></label></div></div></section>`;
}
const header = `<header class="landing-header">
      <div class="landing-header-inner">
        <a class="landing-brand ui-dim ui-focus" href="/" aria-label="VPScope — trang chủ">
          <span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span>
          <span class="landing-wordmark">vpscope</span>
        </a>
        <nav class="landing-nav" aria-label="Điều hướng trang">
          <a class="landing-nav-link ui-dim ui-focus" href="#scope">Theo dõi</a>
          <a class="landing-nav-link ui-dim ui-focus" href="#incidents">Sự cố</a>
          <a class="landing-nav-link ui-dim ui-focus" href="#reports">Báo cáo</a>
          <a class="landing-nav-link ui-dim ui-focus" href="#security">Bảo mật</a>
        </nav>
        <div class="landing-header-actions">
          <a class="landing-login ui-dim ui-focus" href="/dashboard?auth=login">Đăng nhập</a>
          <a class="landing-button landing-button-small ui-press ui-focus" href="/dashboard?auth=register">Bắt đầu miễn phí <svg class="landing-arrow ui-icon-nudge" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7"/></svg></a>
        </div>
      </div>
    </header>`;
const scopeSection = `<section class="landing-scope landing-section" id="scope" aria-labelledby="scope-title">
        <div class="landing-section-inner landing-scope-grid">
          <div class="landing-section-intro">
            <h2 id="scope-title">Từ máy chủ đến từng dịch vụ.</h2>
          </div>
          <div class="landing-scope-list">
            <article class="landing-scope-row">
              <span class="landing-scope-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/><path d="M8 7.5h.01M8 17h.01M12 7.5h4M12 17h4"/></svg></span>
              <div><h3>VPS</h3><p>SSH, tải CPU/RAM, ổ đĩa và thời điểm kiểm tra gần nhất.</p></div>
            </article>
            <article class="landing-scope-row">
              <span class="landing-scope-icon scope-purple" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 8h14v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8Zm3 0V5h8v3M5 12h14M9 12v3m6-3v3"/></svg></span>
              <div><h3>Docker</h3><p>Trạng thái container, mức dùng tài nguyên, port và mạng.</p></div>
            </article>
            <article class="landing-scope-row">
              <span class="landing-scope-icon scope-green" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3m-5-9 3-3 3 5 3-4 2 2"/></svg></span>
              <div><h3>Monitor</h3><p>HTTP/HTTPS, TCP và container; gom kết quả kiểm tra theo thời gian.</p></div>
            </article>
          </div>
        </div>
      </section>`;
const how = `<section class="landing-how landing-section" id="how-it-works" aria-labelledby="how-title">
        <div class="landing-section-inner">
          <div class="landing-section-heading">
            <h2 id="how-title">Một vòng kiểm tra rõ ràng.</h2>
          </div>
          <ol class="landing-flow">
            <li><span class="landing-flow-mark flow-blue" aria-hidden="true"></span><h3>Kết nối VPS</h3><p>Thêm host bằng SSH.</p></li>
            <li><span class="landing-flow-mark flow-purple" aria-hidden="true"></span><h3>Đọc trạng thái</h3><p>Thu thập thông tin hệ thống và Docker qua SSH.</p></li>
            <li><span class="landing-flow-mark flow-green" aria-hidden="true"></span><h3>Kiểm tra dịch vụ</h3><p>Đối chiếu với trạng thái bạn cấu hình.</p></li>
            <li><span class="landing-flow-mark flow-orange" aria-hidden="true"></span><h3>Xem thay đổi</h3><p>Nhận cập nhật trên dashboard và kênh đã cấu hình.</p></li>
          </ol>
        </div>
      </section>`;
const incidents = `<section class="landing-incidents landing-section" id="incidents" aria-labelledby="incidents-title">
        <div class="landing-section-inner landing-incidents-grid">
          <div class="landing-section-intro">
            <h2 id="incidents-title">Theo dấu sự cố đến khi hồi phục.</h2>
          </div>
          <ol class="landing-incident-story" aria-label="Dòng thời gian xử lý sự cố">
            <li class="landing-story-row">
              <span class="landing-story-dot story-warn" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 2.8 19a1.4 1.4 0 0 0 1.2 2h16a1.4 1.4 0 0 0 1.2-2L12 3Z"/><path d="M12 9v4m0 3h.01"/></svg></span>
              <div><strong>Monitor phát hiện lỗi</strong><p>HTTP, TCP hoặc container không đạt trạng thái mong đợi.</p></div>
              <span class="landing-story-tag">Ghi nhận</span>
            </li>
            <li class="landing-story-row">
              <span class="landing-story-dot story-open" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/></svg></span>
              <div><strong>Incident được mở</strong><p>Sự kiện và thời điểm bắt đầu xuất hiện trong dashboard.</p></div>
              <span class="landing-story-tag">Đang theo dõi</span>
            </li>
            <li class="landing-story-row">
              <span class="landing-story-dot story-good" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span>
              <div><strong>Dịch vụ hồi phục</strong><p>Incident tự đóng và thông báo được gửi qua kênh đã cấu hình.</p></div>
              <span class="landing-story-tag">Đã xử lý</span>
            </li>
          </ol>
        </div>
      </section>`;
const reports = `<section class="landing-reports landing-section" id="reports" aria-labelledby="reports-title">
        <div class="landing-section-inner landing-reports-grid">
          <div class="landing-section-intro">
            <h2 id="reports-title">Báo cáo sự cố qua một liên kết.</h2>
            <p>Khách hàng xem mốc thời gian và tình trạng dịch vụ.</p>
            <p class="landing-detail-note">Báo cáo công khai không hiển thị tên VPS hoặc container.</p>
          </div>
          <article class="landing-report-preview" aria-label="Minh họa báo cáo trạng thái công khai">
            <div class="landing-report-top"><span class="landing-report-brand"><span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span>vpscope</span><span class="landing-preview-label">Báo cáo minh họa</span></div>
            <div class="landing-report-label">Báo cáo tình trạng dịch vụ</div>
            <h3>Dịch vụ mẫu</h3>
            <p class="landing-report-state"><span aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></span> Không có sự cố đang mở</p>
            <div class="landing-report-rule"></div>
            <div class="landing-report-event"><span class="landing-report-event-mark" aria-hidden="true"></span><div><strong>Monitor HTTP không phản hồi</strong><small>Thời điểm bắt đầu và hồi phục</small></div><span class="landing-report-resolved">Đã xử lý</span></div>
          </article>
        </div>
      </section>`;
const security = `<section class="landing-security landing-section" id="security" aria-labelledby="security-title">
        <div class="landing-section-inner landing-security-grid">
          <div class="landing-section-intro">
            <h2 id="security-title">Bạn xác nhận trước khi VPScope kết nối.</h2>
          </div>
          <div class="landing-security-steps">
            <article><span class="landing-security-step" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6l-8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg></span><div><h3>Đối chiếu fingerprint</h3><p>VPScope đọc fingerprint SSH trước. Bạn xác minh với nhà cung cấp rồi mới tiếp tục.</p></div></article>
            <article><span class="landing-security-step" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg></span><div><h3>Mã hóa khóa SSH</h3><p>Khóa riêng và passphrase được mã hóa AES-256-GCM trước khi lưu vào MongoDB.</p></div></article>
          </div>
        </div>
      </section>`;
const start = `<section class="landing-start" id="start" aria-labelledby="start-title">
        <div class="landing-section-inner landing-start-inner">
          <div><h2 id="start-title">Bắt đầu với một VPS.</h2><p>Gói Free gồm 1 VPS, 5 monitor, 1 kênh thông báo và 1 ngày lịch sử.</p></div>
          <a class="landing-button landing-button-light ui-press ui-focus" href="/dashboard?auth=register">Tạo tài khoản miễn phí <svg class="landing-arrow ui-icon-nudge" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7"/></svg></a>
        </div>
      </section>`;
const footer = `<footer class="landing-footer">
      <div class="landing-footer-inner">
        <a class="landing-brand ui-dim ui-focus" href="/" aria-label="VPScope — trang chủ"><span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span><span class="landing-wordmark">vpscope</span></a>
        <a class="landing-footer-login ui-dim ui-focus" href="/dashboard?auth=login">Đăng nhập</a>
      </div>
    </footer>`;
export function landingPageMarkup(showDesignPicker = false): string {
  const design = currentDesign();
  const sections = design === 'pulse' ? [incidents,reports,security,how,scopeSection] : design === 'telemetry' ? [reports,scopeSection,how,security,incidents] : [scopeSection,how,incidents,security,reports];
  return `<div class="landing-page" data-palette="sapphire" data-landing-design="${design}">${showDesignPicker ? `<nav class="studio-picker" aria-label="Chọn thiết kế">${(Object.keys(names) as Design[]).map(key=>`<a class="ui-press ui-focus" href="?designs=1&design=${key}" ${key===design?'aria-current="page"':''}>${names[key]}</a>`).join('')}</nav>` : ''}${header}<main>${design === 'signal' ? rack() : design === 'pulse' ? journal() : scope()}${sections.join('')}${start}</main>${footer}</div>`;
}
export function initializeLandingPage(root: HTMLElement, _preview = false): void {
  if (_preview) {
    const page = root.querySelector<HTMLElement>('.landing-page')!;
    const picker = root.querySelector<HTMLElement>('.studio-picker')!;
    const label = document.createElement('label');
    label.className = 'palette-picker';
    label.innerHTML = 'Bảng màu <select><option value="sapphire">Sapphire &amp; cam đồng</option><option value="plum">Tím mận &amp; hổ phách</option><option value="forest">Xanh tín hiệu &amp; thép</option><option value="ocean">Biển sâu</option><option value="sand">Cát ấm</option><option value="original">Màu ban đầu</option></select>';
    picker.after(label);
    const select = label.querySelector('select')!;
    const url = new URL(location.href);
    const initial = url.searchParams.get('palette');
    select.value = Array.from(select.options).some(option => option.value === initial) ? initial! : 'sapphire';
    function applyPalette() {
      page.dataset.palette = select.value;
      picker.querySelectorAll('a').forEach(link => {
        const destination = new URL(link.href);
        destination.searchParams.set('palette', select.value);
        link.href = destination.href;
      });
    }
    select.addEventListener('change', () => {
      applyPalette();
      const current = new URL(location.href);
      current.searchParams.set('palette', select.value);
      history.replaceState(history.state, '', current);
    });
    applyPalette();
  }
  let step = 0;
  const demo = root.querySelector<HTMLElement>('.studio-hero')!;
  function advance() {
    step = (step + 1) % 3;
    demo.dataset.step = String(step);
    demo.querySelectorAll<HTMLElement>('.rack-unit').forEach((unit,i)=>{
      const value = samples[step][i] + '%';
      unit.querySelector('strong')!.textContent = value;
      unit.style.setProperty('--level',value);
    });
    demo.querySelectorAll<HTMLElement>('.log-entry').forEach((el,i)=>el.dataset.active=String(step===i));
    const time = demo.querySelector('[data-time]');
    if(time) time.textContent = '10:00:' + String(step*10).padStart(2,'0');
  }
  const panel = demo.querySelector<HTMLElement>('.rack-frame, .journal-log, .meter')!;
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const playback = document.createElement('button');
  playback.className = 'studio-trigger studio-playback ui-press ui-focus';
  playback.type = 'button';
  panel.after(playback);
  let playing = !preference.matches;
  let pausedByPreference = preference.matches;
  let visible = false;
  let timer = 0;
  function syncPlayback() {
    window.clearInterval(timer);
    demo.dataset.running = String(playing && visible && !document.hidden);
    playback.textContent = playing ? 'Ⅱ  Tạm dừng minh họa' : '▷  Phát minh họa';
    if (pausedByPreference) playback.textContent = '▷  Phát minh họa (đang giảm chuyển động)';
    if (!playing || !visible || document.hidden) return;
    timer = window.setInterval(() => {
      if (slider) readSample((Number(slider.value) + 1) % wave.length);
      else advance();
    }, slider ? 180 : 2200);
  }
  function takeControl() {
    pausedByPreference = false;
    delete demo.dataset.motionAllowed;
    playing = false;
    syncPlayback();
  }
  playback.addEventListener('click', () => {
    playing = !playing;
    pausedByPreference = false;
    demo.dataset.motionAllowed = String(playing);
    syncPlayback();
  });
  demo.querySelector('[data-demo]')?.addEventListener('click', () => {
    takeControl();
    advance();
  });
  const slider = demo.querySelector<HTMLInputElement>('input');
  function readSample(index: number) {
    if(!slider) return;
    slider.value=String(index);
    demo.style.setProperty('--scan', String(index / (wave.length - 1)));
    demo.querySelector('output')!.textContent=wave[index]+'%';
    demo.querySelector('[data-time]')!.textContent=new Date((36000+index*10)*1000).toISOString().slice(11,19);
    demo.querySelectorAll<HTMLElement>('.wave i').forEach((bar,i)=>bar.classList.toggle('selected',i===index));
  }
  slider?.addEventListener('input',()=>{
    takeControl();
    readSample(Number(slider.value));
  });
  demo.querySelector('.wave')?.addEventListener('click',event=>{
    takeControl();
    const rect=(event.currentTarget as Element).getBoundingClientRect();
    readSample(Math.min(63,Math.max(0,Math.floor(((event as MouseEvent).clientX-rect.left)*64/rect.width))));
  });
  readSample(0);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncPlayback();
  });
  observer.observe(panel);
  document.addEventListener('visibilitychange', syncPlayback);
  preference.addEventListener('change', () => {
    takeControl();
    pausedByPreference = preference.matches;
    syncPlayback();
  });
  syncPlayback();
}
