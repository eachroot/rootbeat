(() => {
  'use strict';
  if (window.__rootbeatSshMounted || location.pathname !== '/') return;
  window.__rootbeatSshMounted = true;
  const english = {
    '关闭': 'Close',
    'SSH 黑名单': 'SSH blocklist',
    '同步中': 'Syncing',
    '当前封禁': 'Blocked now',
    '近 24 小时新增': 'Added in 24h',
    'IP 已脱敏': 'IPs masked',
    '登录查看全部': 'Sign in to view all',
    '登录管理页后，返回此页查看完整名单': 'Sign in to the dashboard and return here to see the full list.',
    '查看完整名单': 'View full list',
    '搜索 IP 地址': 'Search by IP address',
    'IP 地址': 'IP address',
    '封禁时间（北京时间）': 'Blocked at (UTC+8)',
    '上一页': 'Previous',
    '下一页': 'Next',
    '时间未记录': 'Time unknown',
    '没有匹配的 IP': 'No IPs match',
    '暂无封禁记录': 'No blocked IPs',
    ' 条 · ': ' entries · ',
    '1 条 · ': '1 entry · ',
    '共 ': 'Total ',
    ' 条 · 更新于 ': ' entries · Updated ',
    '1 条 · 更新于 ': '1 entry · Updated ',
    '（北京时间）': ' (UTC+8)',
    '名单暂不可用，请稍后再试': 'Blocklist unavailable. Try again later.',
    '已启用': 'Enabled',
    '最近同步 ': 'Last synced ',
    '暂不可用': 'Unavailable',
    '等待下一次同步': 'Waiting for the next sync',
    '正在读取名单…': 'Loading blocklist…'
  };
  const tr = text => document.documentElement.lang.startsWith('en') ? english[text] ?? text : text;
  const host = document.createElement('div');
  host.id = 'rootbeat-ssh';
  host.style.cssText = 'pointer-events:auto;min-width:0;position:relative;';
  const root = host.attachShadow({mode: 'open'});
  const add = (p, tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    p.appendChild(node);
    return node;
  };
  function label(parent, tag, cls, source) {
    const node = add(parent,tag,cls,tr(source));
    node.dataset.label = source;
    return node;
  }
  function icon(p, d, size = 14) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('width',size);
    svg.setAttribute('height',size);
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d',d);
    svg.appendChild(path);
    p.appendChild(svg);
  }
  // Shadow stylesheets don't block paint, even when the grid reattaches the card.
  // Reserve the grid slot until card.css sets .card to flex.
  const base = add(root, 'style');
  base.textContent = ':host{min-height:282px}.card{display:none}';
  const css = add(root, 'link');
  css.onerror = () => {
    base.textContent = `
      .card{box-sizing:border-box;min-height:282px;padding:14px;font:14px/1.6 system-ui}
      .line,.stats{display:flex;justify-content:space-between;gap:8px}
      h2{margin:0;font-size:1em}
      svg{vertical-align:middle;margin-inline:3px}
      .stats,.preview{margin:12px 0}
      strong{display:block}
    `;
  };
  css.rel = 'stylesheet';
  css.href = '/rootbeat-ssh/card.css';
  const card = add(root, 'section','card');
  const head = add(card,'div','line head');
  const name = add(head,'h2');
  icon(name,'M12 2 3.5 5.5V11c0 5.4 4 9.2 8.5 11 4.5-1.8 8.5-5.6 8.5-11V5.5L12 2ZM8 11.8l2.6 2.6 5.6-5.6',17);
  label(name,'span','','SSH 黑名单');
  const status = add(head,'span','status',tr('同步中'));
  const stats = add(card,'div','stats');
  const total = add(add(stats,'div'),'strong','','—');
  label(total.parentElement,'span','','当前封禁');
  const recent = add(add(stats,'div'),'strong','accent','—');
  label(recent.parentElement,'span','','近 24 小时新增');
  const preview = add(card,'div','preview');
  const foot = add(card,'div','line foot');
  label(foot,'span','','IP 已脱敏');
  const login = label(foot,'a','action','登录查看全部');
  login.href = '/admin';
  login.target = '_blank';
  login.rel = 'noopener noreferrer';
  const show = label(foot,'button','action','查看完整名单');
  show.hidden = true;
  const arrow = 'M4 12h15m-6-6 6 6-6 6';
  icon(login,arrow);icon(show,arrow);
  const modal = add(root,'dialog','panel');
  modal.setAttribute('aria-labelledby','ban-title');
  const top = add(modal,'div','line');
  const title = label(top,'h2','','SSH 黑名单');
  title.id = 'ban-title';
  const close = add(top,'button','close');
  icon(close,'M6 6l12 12M18 6 6 18',19);
  const caption = add(modal,'p','caption','');
  const search = add(modal,'input','search');
  search.type='search';search.autocomplete='off';
  search.spellcheck=false;
  const thead = add(modal,'div','line thead');
  label(thead,'span','','IP 地址'); label(thead,'span','','封禁时间（北京时间）');
  const list = add(modal,'div','list');
  const pager = add(modal,'div','line pager');
  const prev = label(pager,'button','','上一页');
  const position = add(pager,'span');
  position.setAttribute('aria-live','polite');
  const next = label(pager,'button','','下一页');
  function updateLabels() {
    // Change only the text, preserving button icons and the open dialog.
    for (const node of root.querySelectorAll('[data-label]')) {
      node.firstChild.data = tr(node.dataset.label);
    }
    card.setAttribute('aria-label',tr('SSH 黑名单'));
    login.title = tr('登录管理页后，返回此页查看完整名单');
    close.setAttribute('aria-label',tr('关闭'));
    search.placeholder = tr('搜索 IP 地址');
    search.setAttribute('aria-label',search.placeholder);
  }
  updateLabels();
  const fmt = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const when = (v,short=false) => {
    if (!v) return tr('时间未记录');
    const s = fmt.format(new Date(v*1000)).replaceAll('/','-');
    return short?s.slice(5,16):s;
  };
  let page=0, rows=[], canRead=false, generation=0, busy=false;
  let previewData, fullTime;
  const perPage=10;
  function message(p,t) { p.replaceChildren();label(p,'div','message',t); }
  function draw() {
    if (fullTime !== undefined) {
      caption.textContent=tr('共 ')+(rows.length===1?tr('1 条 · 更新于 '):rows.length+tr(' 条 · 更新于 '))+when(fullTime).slice(11)+tr('（北京时间）');
    }
    const q=search.value.trim().toLowerCase();
    const filtered=rows.filter(([ip])=>ip.toLowerCase().includes(q));
    const pages=Math.max(1,Math.ceil(filtered.length/perPage));
    page=Math.max(0,Math.min(pages-1,page));
    list.replaceChildren();
    for(const [addr,stamp] of filtered.slice(page*perPage,(page+1)*perPage)){
      const row=add(list,'div','line item');
      add(row,'code','',addr);
      add(row,'time','',when(stamp));
    }
    if(!filtered.length) message(list,q?'没有匹配的 IP':'暂无封禁记录');
    position.textContent=(filtered.length===1?tr('1 条 · '):filtered.length+tr(' 条 · '))+(page+1)+' / '+pages;
    prev.disabled=page===0;next.disabled=page>=pages-1;
    list.scrollTop=0;
  }
  function clearPrivate() {
    generation++; fullTime=undefined; rows=[]; page=0; search.value=''; list.replaceChildren();
    caption.textContent='';position.textContent='';prev.disabled=next.disabled=true;
  }
  function leave() {
    clearPrivate();
    if (modal.open) modal.close();
  }
  function session(ok) {
    canRead=ok;
    login.hidden=ok;show.hidden=!ok;
    if(!ok)leave();
  }
  async function get(path) {
    const r=await fetch(path,{cache:'no-store',credentials:'same-origin',redirect:'error',mode:'same-origin',signal:AbortSignal.timeout(8000)});
    if(r.status===401 || r.status===403) {const e=new Error(); e.denied=true;throw e;}
    if(!r.ok || !r.headers.get('content-type')?.includes('application/json'))throw new Error();
    const data=await r.json();
    if(path!='/api/me'){
      const age=(Date.parse(r.headers.get('date'))||Date.now())/1000-data.asOf;
      if(!data.ok || !Array.isArray(data.rows) || !Number.isFinite(age) || Math.abs(age)>100)throw new Error();
    }
    return data;
  }
  async function refreshFull() {
    if(!canRead || !modal.open || document.hidden) return;
    const id=++generation;
    try{
      const data=await get('/api/ssh-bans/full');
      if(id!==generation || !modal.open || document.hidden) return;
      rows=data.rows;
      fullTime=data.asOf;
      draw();
    }catch(e){
      if(id!==generation)return;
      clearPrivate();
      if(e.denied)session(false);
      else message(list,'名单暂不可用，请稍后再试');
    }
  }
  async function refresh() {
    if(document.hidden||!host.isConnected||busy)return;
    busy=true;
    const version=generation;
    try{
      const [publicRes,me]=await Promise.allSettled([get('/api/ssh-bans/preview'), get('/api/me')]);
      if(!host.isConnected || document.hidden)return;
      if(version===generation) session(me.status==='fulfilled'&&me.value.authed===true);
      if(modal.open)refreshFull();
      if(publicRes.status!=='fulfilled')throw new Error();
      const data=publicRes.value;
      if(data.rows.length>4||data.rows.some(r=>typeof r[0]!=='string'||!r[0].includes('*')))throw new Error();
      previewData=data;
    }catch{
      previewData=null;
    }finally{busy=false}
    drawPreview();
  }
  function drawPreview() {
    const data=previewData;
    if(data===undefined){status.textContent=tr('同步中');return;}
    if(!data){
      total.textContent=recent.textContent='—';status.textContent=tr('暂不可用');status.title='';status.className='status';
      message(preview,'等待下一次同步');
      return;
    }
    total.textContent=data.total;recent.textContent=data.recent;
    status.textContent=tr('已启用');status.className='status live';
    status.title=tr('最近同步 ')+when(data.asOf)+tr('（北京时间）');
    preview.replaceChildren();
    for(const [addr,stamp] of data.rows){
      const row=add(preview,'div','line item');
      add(row,'code','',addr);
      const time=add(row,'time','',when(stamp,true));
      time.title=when(stamp)+tr('（北京时间）');
    }
    if(!data.rows.length)message(preview,'暂无封禁记录');
  }
  show.onclick=()=>{
    if(!canRead||modal.open)return;
    clearPrivate();
    message(list,'正在读取名单…');
    modal.showModal();
    refreshFull();
  };
  prev.onclick=()=>{page--;draw()};next.onclick=()=>{page++;draw()};
  search.oninput=()=>{page=0;draw()};
  close.onclick=leave;modal.onclose=clearPrivate;
  modal.addEventListener('click',e=>{
    const b=modal.getBoundingClientRect();
    if(e.target===modal&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))leave();
  });
  function mount() {
    const home=document.querySelector('#app .home-view');
    const holder=home?.querySelector('.nodes [role="tabpanel"]:not([hidden]) > .grid') ||
                 home?.querySelector('.nodes .grid') || home?.querySelector('.node-info') || home;
    if(!holder) { if(modal.open)leave(); return; }
    if(host.parentNode!==holder){
      if(modal.open)leave();
      host.classList.toggle('standalone',!holder.classList.contains('grid'));
      holder.appendChild(host);
      refresh();
    }
  }
  new MutationObserver(() => {
    updateLabels();
    drawPreview();
    if (modal.open && fullTime !== undefined) {
      const scroll=list.scrollTop;
      draw();
      list.scrollTop=scroll;
    }
  }).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  let watching=false;
  const observe=new MutationObserver(()=>{
    if(host.isConnected && !host.classList.contains('standalone'))return;
    if(!watching){watching=true;requestAnimationFrame(()=>{watching=false;mount()})}
  });
  observe.observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)session(false);else refresh()});
  window.addEventListener('pagehide',()=>session(false));
  window.addEventListener('pageshow',refresh);
  window.addEventListener('focus',refresh);
  setInterval(refresh,20000);
  mount();
})();
