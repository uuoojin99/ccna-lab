/* CCNA Lab Simulator - 화면(UI) v2 : 밝은 테마 · 패킷트레이서 스타일 */
(function () {
  'use strict';
  const C = window.CCNA, LABS = window.CCNA_LABS;
  const STORE = 'ccna-lab-v2';
  const $ = id => document.getElementById(id);
  const svgNS = 'http://www.w3.org/2000/svg';

  /* ---------- 상태 ---------- */
  let store = load();
  let labId = store.current;
  let S = store.states[labId] || (store.states[labId] = lab().setup());
  let sessions = {}, term = {};
  let cur = firstDev(), busy = false;
  let prevDone = new Set();

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE));
      if (raw && raw.states && LABS.some(l => l.id === raw.current)) return raw;
    } catch (e) { /* 무시 */ }
    return { current: LABS[0].id, states: {} };
  }
  function save() {
    store.states[labId] = S;
    store.current = labId;
    try { localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) { /* 무시 */ }
  }
  function lab() { return LABS.find(l => l.id === labId); }
  function order() { return Object.keys(S.topo.nodes); }
  function firstDev() { const l = lab(); return Object.keys(l.solution || {})[0] || order()[0]; }
  function isHost(d) { return d.type === 'pc' || d.type === 'phone'; }
  function sess(id) {
    if (!sessions[id]) {
      sessions[id] = C.newSession(S, id);
      term[id] = term[id] || { buf: '', hist: [], hi: 0, unread: false };
      term[id].buf = C.boot(sessions[id]).out.join('\n') + '\n';
    }
    return sessions[id];
  }
  let scriptToken = 0;
  function resetSessions() { sessions = {}; term = {}; prevDone = new Set(); scriptToken++; busy = false; }

  /* ---------- 실습 선택 ---------- */
  function buildLabSelect() {
    const sel = $('labSelect');
    sel.innerHTML = '';
    for (const l of LABS) {
      const o = document.createElement('option');
      o.value = l.id;
      o.textContent = `LAB ${String(l.n).padStart(2, '0')} — ${l.title}`;
      sel.appendChild(o);
    }
    sel.value = labId;
    sel.onchange = () => switchLab(sel.value);
    const i = LABS.findIndex(l => l.id === labId);
    $('prevBtn').disabled = i <= 0;
    $('nextBtn').disabled = i >= LABS.length - 1;
  }
  $('prevBtn').onclick = () => { const i = LABS.findIndex(l => l.id === labId); if (i > 0) switchLab(LABS[i - 1].id); };
  $('nextBtn').onclick = () => { const i = LABS.findIndex(l => l.id === labId); if (i < LABS.length - 1) switchLab(LABS[i + 1].id); };
  function switchLab(id) {
    save();
    labId = id;
    if (!store.states[id]) store.states[id] = lab().setup();
    S = store.states[id];
    resetSessions();
    cur = firstDev();
    save();
    renderAll(true);
  }
  let resetArmed = null;
  $('resetBtn').onclick = () => {
    const b = $('resetBtn');
    if (!resetArmed) {
      b.textContent = '정말 초기화할까요?';
      b.classList.add('danger');
      resetArmed = setTimeout(() => { resetArmed = null; b.textContent = '↺ 초기화'; b.classList.remove('danger'); }, 3000);
      return;
    }
    clearTimeout(resetArmed); resetArmed = null;
    b.textContent = '↺ 초기화'; b.classList.remove('danger');
    store.states[labId] = lab().setup();
    S = store.states[labId];
    resetSessions();
    save();
    renderAll(true);
  };

  /* ---------- SVG 도우미 ---------- */
  function el(tag, attrs, parent) {
    const e = document.createElementNS(svgNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function defs(svg) {
    const d = el('defs', {}, svg);
    const grad = (id, stops, x2 = 0, y2 = 1) => {
      const g = el('linearGradient', { id, x1: 0, y1: 0, x2, y2 }, d);
      stops.forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, g));
    };
    grad('gRtBody', [[0, '#3d8fd6'], [0.5, '#1f6fb8'], [1, '#155a99']], 1, 0);
    grad('gRtTop', [[0, '#a9d4f5'], [1, '#6db3e8']]);
    grad('gSwFront', [[0, '#2a7fcb'], [1, '#17609f']]);
    grad('gSwTop', [[0, '#b5dbf7'], [1, '#78bbec']]);
    grad('gSwSide', [[0, '#1b5f98'], [1, '#124a79']]);
    grad('gMon', [[0, '#efe9d9'], [1, '#d6cdb6']]);
    grad('gScreen', [[0, '#4aa3e0'], [1, '#1d6fb3']]);
    grad('gPhone', [[0, '#5d6670'], [1, '#353b42']]);
    const f = el('filter', { id: 'shadow', x: '-30%', y: '-30%', width: '160%', height: '170%' }, d);
    el('feDropShadow', { dx: 0, dy: 2, stdDeviation: 2, 'flood-color': '#000', 'flood-opacity': 0.22 }, f);
  }
  // 패킷트레이서 느낌의 장비 아이콘
  const ARROW = 'stroke="#fff" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  function icon(g, type) {
    const w = el('g', { filter: 'url(#shadow)' }, g);
    if (type === 'router') {
      // 원통형 라우터 (윗면에 4방향 화살표)
      w.innerHTML =
        '<path d="M-30,-6 v16 a30,10 0 0 0 60,0 v-16" fill="url(#gRtBody)" stroke="#0f4a80" stroke-width="1.2"/>' +
        '<ellipse cx="0" cy="-6" rx="30" ry="10" fill="url(#gRtTop)" stroke="#0f4a80" stroke-width="1.2"/>' +
        `<g transform="translate(0,-6) scale(1,0.36)" ${ARROW} stroke-width="4.5">` +
        '<path d="M-5,-5 L-19,-19 m0,9 v-9 h9"/><path d="M5,5 L19,19 m0,-9 v9 h-9"/>' +
        '<path d="M5,-5 L19,-19 m-9,0 h9 v9"/><path d="M-5,5 L-19,19 m9,0 h-9 v-9"/></g>';
    } else if (type === 'switch') {
      // 직육면체 스위치 (윗면에 화살표 4개)
      w.innerHTML =
        '<path d="M-34,-4 L-22,-16 L38,-16 L26,-4 Z" fill="url(#gSwTop)" stroke="#0f4a80" stroke-width="1.1"/>' +
        '<path d="M26,-4 L38,-16 L38,4 L26,16 Z" fill="url(#gSwSide)" stroke="#0f4a80" stroke-width="1.1"/>' +
        '<rect x="-34" y="-4" width="60" height="20" fill="url(#gSwFront)" stroke="#0f4a80" stroke-width="1.1"/>' +
        `<g ${ARROW} stroke-width="1.6">` +
        '<path d="M-22,-12.5 h18 m-4,-2 l4,2 l-4,2"/><path d="M20,-12.5 h-18 m4,-2 l-4,2 l4,2"/>' +
        '<path d="M-14,-7.5 h-14 m4,-2 l-4,2 l4,2"/><path d="M10,-7.5 h14 m-4,-2 l4,2 l-4,2"/></g>' +
        '<g fill="#bfe1fb" opacity=".85"><rect x="-28" y="6" width="4" height="3"/><rect x="-21" y="6" width="4" height="3"/><rect x="-14" y="6" width="4" height="3"/><rect x="-7" y="6" width="4" height="3"/><rect x="0" y="6" width="4" height="3"/><rect x="7" y="6" width="4" height="3"/></g>';
    } else if (type === 'pc') {
      // 베이지 모니터 + 키보드
      w.innerHTML =
        '<rect x="-22" y="-24" width="44" height="32" rx="3" fill="url(#gMon)" stroke="#8c8370" stroke-width="1.2"/>' +
        '<rect x="-18" y="-20" width="36" height="24" rx="1.5" fill="url(#gScreen)"/>' +
        '<path d="M-15,-17 L-4,-17 L-15,-6 Z" fill="#fff" opacity=".25"/>' +
        '<path d="M-6,8 L6,8 L9,14 L-9,14 Z" fill="#cfc6ae" stroke="#8c8370" stroke-width="1"/>' +
        '<path d="M-22,16 L22,16 L26,22 L-26,22 Z" fill="#e4dcc6" stroke="#8c8370" stroke-width="1"/>';
    } else {
      // IP 전화기
      w.innerHTML =
        '<path d="M-24,-6 L24,-6 L28,16 L-28,16 Z" fill="url(#gPhone)" stroke="#22272c" stroke-width="1.1"/>' +
        '<rect x="-26" y="-20" width="12" height="30" rx="5" fill="#2b3036" stroke="#111" stroke-width="1" transform="rotate(-8 -20 -5)"/>' +
        '<rect x="-8" y="-3" width="26" height="9" rx="1" fill="#9fd3a6"/>' +
        '<g fill="#cfd5db"><rect x="-8" y="8" width="5" height="3"/><rect x="-1" y="8" width="5" height="3"/><rect x="6" y="8" width="5" height="3"/><rect x="13" y="8" width="5" height="3"/></g>';
    }
  }
  const MODEL = { router: 'Router', switch: 'Switch', pc: 'PC', phone: 'IP Phone' };

  /* ---------- 링크 형상 (병렬 링크는 간격을 둠) ---------- */
  let geo = {};
  function computeGeo() {
    geo = {};
    const N = S.topo.nodes, groups = {};
    for (const l of S.topo.links) {
      const k = [l.a[0], l.b[0]].sort().join('|');
      (groups[k] = groups[k] || []).push(l);
    }
    for (const k in groups) {
      const arr = groups[k];
      arr.forEach((l, i) => {
        const A = N[l.a[0]], B = N[l.b[0]];
        const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1;
        const sgn = l.a[0] < l.b[0] ? 1 : -1;
        const nx = -dy / len * sgn, ny = dx / len * sgn;
        const off = (i - (arr.length - 1) / 2) * 16;
        geo[l.id] = { ax: A.x + nx * off, ay: A.y + ny * off, bx: B.x + nx * off, by: B.y + ny * off, ux: dx / len, uy: dy / len, nx, ny, off };
      });
    }
  }
  // 장비 중심에서 링크 방향으로 아이콘·이름 영역의 가장자리까지 거리
  function edge(dev, ux, uy) {
    const d = S.devices[dev];
    const hasLo = d.type === 'router' && Object.keys(d.interfaces).some(k => k.startsWith('Loopback') && d.interfaces[k].ip);
    const top = hasLo && loOnTop(dev);
    const hw = d.type === 'switch' ? 44 : 36, up = top ? 42 : 30, down = hasLo && !top ? 70 : isHost(d) ? 64 : 58;
    const tx = Math.abs(ux) > 1e-6 ? hw / Math.abs(ux) : 1e9;
    const ty = Math.abs(uy) > 1e-6 ? (uy > 0 ? down : up) / Math.abs(uy) : 1e9;
    return Math.min(tx, ty);
  }
  // 아래로 나가는 링크가 많으면 Loopback 표시를 아이콘 위에 둠
  function loOnTop(dev) {
    const N = S.topo.nodes, me = N[dev];
    let dn = 0, upc = 0;
    for (const l of S.topo.links) {
      const o = l.a[0] === dev ? l.b[0] : l.b[0] === dev ? l.a[0] : null;
      if (!o) continue;
      const dy = N[o].y - me.y, len = Math.hypot(N[o].x - me.x, dy) || 1;
      if (dy / len > 0.3) dn++; else if (dy / len < -0.3) upc++;
    }
    return dn > upc;
  }
  function edgeOn(lid, dev) { const g = geo[lid], s = linkById(lid).a[0] === dev ? 1 : -1; return edge(dev, g.ux * s, g.uy * s); }
  function linkById(id) { return S.topo.links.find(x => x.id === id); }
  function pointOn(lid, fromDev, dist) {
    const g = geo[lid], l = linkById(lid);
    const fromA = l.a[0] === fromDev;
    const sx = fromA ? g.ax : g.bx, sy = fromA ? g.ay : g.by;
    const s = fromA ? 1 : -1;
    return [sx + g.ux * dist * s, sy + g.uy * dist * s];
  }

  /* ---------- 토폴로지 ---------- */
  function portColor(id, port) {
    const d = S.devices[id];
    const st = C.ifStatus(S, id, port);
    if (!isHost(d) && st.status === 'administratively down') return '#f59e0b';
    if (d.type === 'switch' && st.proto === 'up') {
      const ms = C.memberState(S, id, port);
      if (ms && ms !== 'P') return '#f59e0b';
    }
    return st.proto === 'up' ? '#16a34a' : '#dc2626';
  }
  function isTrunkLink(l) {
    return [l.a, l.b].some(([d, p]) => { const x = S.devices[d].interfaces && S.devices[d].interfaces[p]; return S.devices[d].type === 'switch' && x && x.mode === 'trunk' && x.modeSet; });
  }
  function renderTopo() {
    const svg = $('topo');
    svg.innerHTML = '';
    defs(svg);
    computeGeo();
    const N = S.topo.nodes;
    // 링크
    for (const l of S.topo.links) {
      const g = geo[l.id], up = C.linkUp(S, l);
      el('line', { x1: g.ax, y1: g.ay, x2: g.bx, y2: g.by, class: 'link' + (up ? '' : ' down') + (isTrunkLink(l) ? ' trunk' : '') }, svg);
    }
    // EtherChannel 표시 (점선 타원)
    for (const id of order()) {
      const d = S.devices[id];
      if (d.type !== 'switch') continue;
      const grp = {};
      for (const l of S.topo.links) {
        const end = l.a[0] === id ? l.a : l.b[0] === id ? l.b : null;
        if (!end) continue;
        const x = d.interfaces[end[1]];
        if (x && x.cg != null) (grp[x.cg] = grp[x.cg] || []).push(l);
      }
      for (const cg in grp) {
        const ls = grp[cg];
        const pts = ls.map(l => pointOn(l.id, id, edgeOn(l.id, id) + 26));
        const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        const g0 = geo[ls[0].id];
        const ang = Math.atan2(g0.uy, g0.ux) * 180 / Math.PI;
        const spread = 6 + 8 * ls.length;
        const ok = C.poStatus(S, id, 'Port-channel' + cg) === 'up';
        el('ellipse', { cx, cy, rx: 8, ry: spread, transform: `rotate(${ang} ${cx} ${cy})`, class: 'po' + (ok ? ' up' : '') }, svg);
        const t = el('text', { x: cx, y: cy + spread + 14, class: 'po-t' + (ok ? ' up' : ''), 'text-anchor': 'middle' }, svg);
        t.textContent = 'Po' + cg;
      }
    }
    // 포트 표시등 + 포트 이름
    for (const l of S.topo.links) {
      [l.a, l.b].forEach(([dev, port]) => {
        const d = S.devices[dev], r = edgeOn(l.id, dev);
        const [px, py] = pointOn(l.id, dev, r);
        el('path', { d: tri(px, py, l, dev), fill: portColor(dev, port), stroke: '#fff', 'stroke-width': 0.8 }, svg);
        if (d.type === 'pc') return;
        const g = geo[l.id], side = g.off < 0 ? -1 : 1;
        const nx = g.nx * side, ny = g.ny * side;
        const [qx, qy] = pointOn(l.id, dev, r + 16);
        const t = el('text', { x: qx + nx * 11, y: qy + ny * 11 + 4, class: 'port', 'text-anchor': 'middle' }, svg);
        t.textContent = d.type === 'phone' ? port : C.shortIf(port).replace('Et', 'e');
      });
    }
    // 장비
    for (const id of order()) {
      const n = N[id], d = S.devices[id];
      const g = el('g', { class: 'node' + (id === cur ? ' sel' : ''), transform: `translate(${n.x},${n.y})`, tabindex: 0, role: 'button', 'aria-label': id + ' 콘솔 열기' }, svg);
      el('rect', { x: -44, y: -30, width: 88, height: d.type === 'router' && !loOnTop(id) ? 100 : 88, rx: 10, class: 'halo' }, g);
      icon(g, d.type);
      const name = el('text', { x: 0, y: 39, class: 'label', 'text-anchor': 'middle' }, g);
      name.textContent = d.hostname;
      const model = el('text', { x: 0, y: 52, class: 'model', 'text-anchor': 'middle' }, g);
      model.textContent = isHost(d) ? (d.ip ? d.ip + '/' + C.maskBits(d.mask) : MODEL[d.type]) : MODEL[d.type];
      if (d.type === 'router') {
        const lo = Object.keys(d.interfaces).find(k => k.startsWith('Loopback') && d.interfaces[k].ip);
        if (lo) { const t = el('text', { x: 0, y: loOnTop(id) ? -30 : 65, class: 'model lo', 'text-anchor': 'middle' }, g); t.textContent = 'Lo0 ' + d.interfaces[lo].ip; }
      }
      g.addEventListener('click', () => select(id));
      g.addEventListener('keydown', e => { if (e.key === 'Enter') select(id); });
    }
  }
  // 링크 방향을 향하는 작은 삼각형 (패킷트레이서 링크 표시등)
  function tri(x, y, l, dev) {
    const g = geo[l.id], s = l.a[0] === dev ? 1 : -1;
    const ux = g.ux * s, uy = g.uy * s, nx = -uy, ny = ux;
    const f = v => v.toFixed(1);
    return `M${f(x + ux * 6)},${f(y + uy * 6)} L${f(x - ux * 4 + nx * 5)},${f(y - uy * 4 + ny * 5)} L${f(x - ux * 4 - nx * 5)},${f(y - uy * 4 - ny * 5)} Z`;
  }

  /* ---------- 패킷 애니메이션 ---------- */
  let animToken = 0;
  function animate(a) {
    const token = ++animToken;
    const svg = $('topo');
    const steps = a.fwd.map(m => ({ m, back: false })).concat(a.ok ? a.back.map(m => ({ m, back: true })) : []);
    if (!steps.length) return;
    const env = el('g', { class: 'pkt' }, svg);
    el('rect', { x: -9, y: -6, width: 18, height: 12, rx: 2 }, env);
    el('path', { d: 'M-9,-6 L0,1 L9,-6', fill: 'none' }, env);
    let i = 0, last = [0, 0];
    const per = Math.max(160, Math.min(340, 2600 / steps.length));
    function pos(m, k) {
      const g = geo[m.link], l = linkById(m.link);
      if (!g || !l) return last;
      const fromA = l.a[0] === m.from;
      const [sx, sy, ex, ey] = fromA ? [g.ax, g.ay, g.bx, g.by] : [g.bx, g.by, g.ax, g.ay];
      return [sx + (ex - sx) * k, sy + (ey - sy) * k];
    }
    function step(t0) {
      if (token !== animToken || i >= steps.length) { finish(); return; }
      const { m, back } = steps[i];
      env.setAttribute('class', 'pkt' + (back ? ' back' : a.ok ? '' : ' fail'));
      const k = Math.min(1, (performance.now() - t0) / per);
      last = pos(m, k);
      env.setAttribute('transform', `translate(${last[0]},${last[1]})`);
      if (k >= 1) { i++; requestAnimationFrame(() => step(performance.now())); }
      else requestAnimationFrame(() => step(t0));
    }
    function finish() {
      if (!a.ok && token === animToken) {
        const xm = el('text', { x: last[0], y: last[1] + 8, 'text-anchor': 'middle', fill: '#dc2626', 'font-size': 24, 'font-weight': 900 }, svg);
        xm.textContent = '✕';
        setTimeout(() => xm.remove(), 1200);
      }
      env.remove();
    }
    step(performance.now());
  }

  /* ---------- 터미널 ---------- */
  const out = $('out'), input = $('cmd'), screen = $('screen');
  function append(id, text) {
    term[id].buf += text;
    if (term[id].buf.length > 200000) term[id].buf = term[id].buf.slice(-150000);
    if (id === cur) { out.textContent = term[id].buf; scrollDown(); }
    else { term[id].unread = true; renderTabs(); }
  }
  function scrollDown() { screen.scrollTop = screen.scrollHeight; }
  function renderPrompt() {
    const s = sess(cur);
    $('prompt').textContent = C.prompt(s);
    input.type = C.isMasked(s) ? 'password' : 'text';
    $('cmdline').classList.toggle('busy', busy);
  }
  function renderTerm() {
    sess(cur);
    term[cur].unread = false;
    out.textContent = term[cur].buf;
    renderPrompt();
    scrollDown();
    const d = S.devices[cur];
    $('termTitle').textContent = d.hostname + (isHost(d) ? ' — Command Prompt' : ' — CLI');
    $('termIco').innerHTML = TAB_ICO[d.type];
  }
  const TAB_ICO = {
    router: '<svg viewBox="-16 -12 32 24"><path d="M-14,-3 v8 a14,5 0 0 0 28,0 v-8" fill="#1f6fb8"/><ellipse cx="0" cy="-3" rx="14" ry="5" fill="#8cc4ee"/></svg>',
    switch: '<svg viewBox="-16 -12 32 24"><path d="M-14,-2 L-8,-8 L16,-8 L10,-2 Z" fill="#8cc4ee"/><rect x="-14" y="-2" width="24" height="10" fill="#1f6fb8"/><path d="M10,-2 L16,-8 L16,2 L10,8Z" fill="#155a99"/></svg>',
    pc: '<svg viewBox="-16 -12 32 24"><rect x="-11" y="-11" width="22" height="16" rx="2" fill="#e4dcc6" stroke="#8c8370"/><rect x="-8" y="-8" width="16" height="10" fill="#2a86cc"/><rect x="-5" y="6" width="10" height="3" fill="#cfc6ae"/></svg>',
    phone: '<svg viewBox="-16 -12 32 24"><path d="M-12,-3 L12,-3 L14,9 L-14,9Z" fill="#454c54"/><rect x="-13" y="-10" width="6" height="16" rx="3" fill="#2b3036"/><rect x="-3" y="-1" width="12" height="4" fill="#9fd3a6"/></svg>',
  };
  function renderTabs() {
    const box = $('tabs');
    box.innerHTML = '';
    for (const id of order()) {
      const d = S.devices[id];
      const b = document.createElement('button');
      b.className = id === cur ? 'on' : '';
      b.innerHTML = `<span class="ico">${TAB_ICO[d.type]}</span><span></span>`;
      b.lastChild.textContent = d.hostname;
      if (term[id] && term[id].unread && id !== cur) { const u = document.createElement('i'); u.className = 'unread'; b.appendChild(u); }
      b.onclick = () => select(id);
      box.appendChild(b);
    }
  }
  function renderPcForm() {
    const d = S.devices[cur], f = $('pcForm');
    f.hidden = !isHost(d);
    if (isHost(d)) { $('pcIp').value = d.ip || ''; $('pcMask').value = d.mask || ''; $('pcGw').value = d.gw || ''; }
  }
  function select(id) {
    if (busy) return;
    cur = id;
    renderTabs(); renderTopo(); renderTerm(); renderPcForm();
    openModal();
  }

  /* ---------- CLI 모달 창 ---------- */
  const modal = $('termModal'), win = modal.querySelector('.modal-win');
  function modalOpen() { return !modal.hidden; }
  function openModal() {
    const first = modal.hidden;
    modal.hidden = false;
    if (first) scrollDown();
    input.focus();
  }
  function closeModal() { modal.hidden = true; }
  $('termClose').onclick = closeModal;
  $('termBackdrop').onclick = closeModal;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modalOpen()) { e.preventDefault(); closeModal(); } });
  // 제목 표시줄을 끌어 창 이동
  $('modalBar').addEventListener('pointerdown', e => {
    if (e.target.closest('button') || window.innerWidth <= 760) return;
    const r = win.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    win.classList.add('moved');
    const move = ev => {
      const x = Math.min(Math.max(ev.clientX - dx, 8 - r.width + 80), window.innerWidth - 80);
      const y = Math.min(Math.max(ev.clientY - dy, 0), window.innerHeight - 40);
      win.style.left = x + 'px'; win.style.top = y + 'px';
    };
    move(e);
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });

  function submit(raw, echoOverride) {
    if (busy) return;
    const id = cur, s = sess(id);
    const masked = C.isMasked(s);
    append(id, C.prompt(s) + (echoOverride != null ? echoOverride : (masked ? '' : raw)) + '\n');
    if (!masked && raw.trim()) term[id].hist.push(raw);
    term[id].hi = term[id].hist.length;
    handle(id, C.exec(s, raw));
  }
  function handle(id, r) {
    if (r.clear) term[id].buf = '';
    if (r.out.length) append(id, r.out.join('\n') + '\n');
    else if (r.clear && id === cur) out.textContent = '';
    for (const dev of Object.keys(r.logs)) {
      if (dev === id) continue;
      sess(dev);
      append(dev, r.logs[dev].join('\n') + '\n');
    }
    r.anims.forEach(animate);
    const own = r.logs[id];
    const finish = () => { if (own) append(id, own.join('\n') + '\n'); busy = false; after(); };
    if (r.stream.length) {
      busy = true; renderPrompt();
      let i = 0;
      const next = () => {
        if (i >= r.stream.length) { finish(); return; }
        const it = r.stream[i++];
        setTimeout(() => { append(id, it.t); next(); }, it.d);
      };
      next();
    } else finish();
  }
  function after() {
    save();
    renderTopo(); renderTabs(); renderTasks(); renderPcForm(); renderPrompt();
    scrollDown();
  }

  input.addEventListener('keydown', e => {
    const s = sess(cur), T = term[cur];
    if (busy) { e.preventDefault(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = input.value; input.value = '';
      submit(v);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      input.value = C.complete(s, input.value);
    } else if (e.key === '?' && !C.isMasked(s) && !isHost(S.devices[cur])) {
      e.preventDefault();
      const v = input.value;
      append(cur, C.prompt(s) + v + '?\n' + C.help(s, v).join('\n') + '\n\n');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (T.hi > 0) { T.hi--; input.value = T.hist[T.hi]; }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (T.hi < T.hist.length - 1) { T.hi++; input.value = T.hist[T.hi]; } else { T.hi = T.hist.length; input.value = ''; }
    } else if (e.ctrlKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (!['user', 'priv', 'pc'].includes(s.mode) && !s.pending) { input.value = ''; submit('end', '^Z'); }
    } else if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      T.buf = ''; out.textContent = '';
    } else if (e.ctrlKey && (e.key === 'c' || e.key === 'C') && !window.getSelection().toString()) {
      e.preventDefault();
      append(cur, C.prompt(s) + input.value + '^C\n'); input.value = '';
    }
  });
  screen.addEventListener('click', () => { if (!window.getSelection().toString()) input.focus(); });

  $('pcForm').addEventListener('submit', e => {
    e.preventDefault();
    const ip = $('pcIp').value.trim(), mask = $('pcMask').value.trim(), gw = $('pcGw').value.trim();
    submit(['ipconfig', ip, mask, gw].filter(Boolean).join(' '));
  });

  /* ---------- 실습 패널 ---------- */
  // 해설용 간단 마크다운: **굵게**, `코드`
  function md(text, parent) {
    for (const p of String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
      if (!p) continue;
      let n;
      if (p.startsWith('**')) { n = document.createElement('strong'); n.textContent = p.slice(2, -2); }
      else if (p.startsWith('`')) { n = document.createElement('code'); n.textContent = p.slice(1, -1); }
      else n = document.createTextNode(p);
      parent.appendChild(n);
    }
  }
  function renderLab() {
    const l = lab();
    $('labNum').textContent = 'LAB ' + String(l.n).padStart(2, '0');
    $('labTopic').textContent = l.topic;
    $('labTitle').textContent = l.title;
    $('labGoal').textContent = l.intro;
    const tb = $('labTable');
    tb.innerHTML = '';
    tb.hidden = !l.table;
    if (l.table) {
      const head = l.tableHead || ['Item', 'Value'];
      const th = document.createElement('thead'), tr = document.createElement('tr');
      head.forEach(h => { const c = document.createElement('th'); c.textContent = h; tr.appendChild(c); });
      th.appendChild(tr); tb.appendChild(th);
      const body = document.createElement('tbody');
      l.table.forEach(row => { const r = document.createElement('tr'); row.forEach(c => { const td = document.createElement('td'); td.textContent = c; r.appendChild(td); }); body.appendChild(r); });
      tb.appendChild(body);
    }
    const ex = $('explain');
    ex.innerHTML = '';
    (l.explain || []).forEach(p => { const li = document.createElement('li'); md(p, li); ex.appendChild(li); });
    $('verify').textContent = l.verify || '';
    $('verifyRow').hidden = !l.verify;
    $('explainBox').open = false;
    const sol = $('solution');
    sol.innerHTML = '';
    $('solBox').open = false;
    for (const [dev, cmds] of Object.entries(l.solution || {})) {
      const box = document.createElement('div'); box.className = 'sol-dev';
      const h = document.createElement('header');
      const name = document.createElement('span'); name.textContent = dev;
      const btn = document.createElement('button'); btn.className = 'btn small'; btn.textContent = '▶ 이 장비에 입력';
      btn.onclick = () => runScript(dev, cmds);
      h.append(name, btn);
      const pre = document.createElement('pre'); pre.textContent = cmds.join('\n');
      box.append(h, pre); sol.appendChild(box);
    }
    renderTasks(true);
  }
  function renderTasks(fresh) {
    const l = lab(), ul = $('tasks');
    const results = l.tasks.map(t => { try { return !!t.c(S); } catch (e) { return false; } });
    ul.innerHTML = '';
    l.tasks.forEach((t, i) => {
      const li = document.createElement('li');
      li.className = results[i] ? 'ok' : '';
      if (results[i] && !fresh && !prevDone.has(i)) li.classList.add('flash');
      const m = t.t.match(/^(Task \d+|Verify):\s*(.*)$/);
      li.innerHTML = '<span class="ck"></span><span class="tt"><b></b> <span></span></span>';
      li.querySelector('b').textContent = m ? m[1] : '';
      li.querySelector('.tt span').textContent = m ? m[2] : t.t;
      ul.appendChild(li);
    });
    prevDone = new Set(results.map((v, i) => v ? i : -1).filter(i => i >= 0));
    const n = results.filter(Boolean).length, total = results.length;
    $('labCount').textContent = `${n} / ${total}`;
    $('labBar').style.width = (n / total * 100) + '%';
    $('done').hidden = n !== total;
  }

  // 정답 명령을 터미널에 순서대로 입력
  function runScript(dev, cmds) {
    if (busy) return;
    select(dev);
    const s = sess(dev);
    const queue = [];
    if (s.pending && s.pending.type === 'return') queue.push('');
    if (!['user', 'priv', 'pc'].includes(s.mode)) queue.push('end');
    queue.push(...cmds);
    const token = ++scriptToken;
    const tick = () => {
      if (cur !== dev || token !== scriptToken) return;
      if (busy) { setTimeout(tick, 150); return; }
      const ss = sess(dev);
      if (ss.pending && ss.pending.type !== 'return' && !C.isMasked(ss)) { submit(''); setTimeout(tick, 200); return; } // 확인 질문은 Enter
      if (!queue.length || C.isMasked(ss)) return;
      submit(queue.shift());
      setTimeout(tick, 200);
    };
    tick();
  }

  function renderAll(fresh) {
    buildLabSelect();
    renderLab();
    renderTopo(); renderTabs(); renderTerm(); renderPcForm();
    if (fresh && modalOpen()) input.focus();
  }

  renderAll(true);
})();
