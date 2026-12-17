/* CCNA Lab Simulator - 시뮬레이션 엔진 (v2)
 * 실습마다 다른 토폴로지(S.topo)를 사용합니다.
 * 지원: IOS CLI 모드, VLAN/트렁크/음성 VLAN, EtherChannel(LACP/PAgP/on), LLDP/CDP,
 *       IPv4/IPv6 주소, 정적 라우팅, OSPF(network/인터페이스 방식, priority, DR/BDR), ping/traceroute.
 * DOM을 사용하지 않으므로 Node.js에서도 테스트할 수 있습니다.
 */
(function (root) {
  'use strict';

  /* ===================== IPv4 유틸 ===================== */
  function isIP(s) {
    if (typeof s !== 'string') return false;
    const m = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    return !!m && m.slice(1).every(x => +x <= 255);
  }
  function ip2n(s) { const p = s.split('.').map(Number); return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0; }
  function n2ip(n) { n = n >>> 0; return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); }
  function isMask(s) { if (!isIP(s)) return false; const inv = (~ip2n(s)) >>> 0; return ((inv + 1) & inv) === 0; }
  function maskBits(m) { let n = ip2n(m), c = 0; while (n) { c += n & 1; n >>>= 1; } return c; }
  function len2mask(l) { return n2ip(l <= 0 ? 0 : (0xFFFFFFFF << (32 - l)) >>> 0); }
  function andIP(a, m) { return (ip2n(a) & ip2n(m)) >>> 0; }
  function netOf(a, m) { return n2ip(andIP(a, m)); }
  function inNet(ip, net, mask) { return andIP(ip, mask) === andIP(net, mask); }
  function wildMatch(ip, net, wild) { const k = (~ip2n(wild)) >>> 0; return ((ip2n(ip) & k) >>> 0) === ((ip2n(net) & k) >>> 0); }
  function pad(s, n) { s = String(s); return s.length >= n ? s + ' ' : s + ' '.repeat(n - s.length); }
  function padL(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }

  /* ===================== IPv6 유틸 ===================== */
  const ALL128 = (1n << 128n) - 1n;
  function v6parse(s) {
    if (typeof s !== 'string') return null;
    s = s.toLowerCase();
    if (!/^[0-9a-f:]+$/.test(s)) return null;
    const dbl = s.split('::');
    if (dbl.length > 2) return null;
    const head = dbl[0] ? dbl[0].split(':') : [];
    const tail = dbl.length === 2 && dbl[1] ? dbl[1].split(':') : [];
    if (dbl.length === 1 && head.length !== 8) return null;
    const fill = 8 - head.length - tail.length;
    if (dbl.length === 2 && fill < 1) return null;
    const parts = head.concat(Array(dbl.length === 2 ? fill : 0).fill('0'), tail);
    if (parts.length !== 8 || parts.some(p => !/^[0-9a-f]{1,4}$/.test(p))) return null;
    return parts.reduce((a, p) => (a << 16n) + BigInt(parseInt(p, 16)), 0n);
  }
  function v6fmt(n) {
    const parts = [];
    for (let i = 7; i >= 0; i--) parts.push(Number((n >> BigInt(i * 16)) & 0xffffn).toString(16));
    let best = -1, bl = 0;
    for (let i = 0; i < 8;) {
      if (parts[i] === '0') { let j = i; while (j < 8 && parts[j] === '0') j++; if (j - i > bl && j - i >= 2) { best = i; bl = j - i; } i = j; } else i++;
    }
    if (best < 0) return parts.join(':');
    return parts.slice(0, best).join(':') + '::' + parts.slice(best + bl).join(':');
  }
  function v6norm(s) { const n = v6parse(s); return n === null ? null : v6fmt(n); }
  function v6mask(len) { return len === 0 ? 0n : ALL128 ^ ((1n << BigInt(128 - len)) - 1n); }
  function v6inNet(a, b, len) { const m = v6mask(len); return (v6parse(a) & m) === (v6parse(b) & m); }

  /* ===================== 장비 생성 ===================== */
  function eth(slots) { const out = []; for (let s = 0; s < slots; s++) for (let p = 0; p < 4; p++) out.push('Ethernet' + s + '/' + p); return out; }
  function baseDev(type, host) {
    return {
      type, hostname: host, enableSecret: null, enablePassword: null, interfaces: {},
      lines: { con: { password: null, login: false }, vty: { password: null, login: false, transport: null } },
      banner: null, domainLookup: true, domainName: null, pwEnc: false, startup: null, startupObj: null,
      lldp: false, cdp: true,
    };
  }
  function rtPort() { return { ip: null, mask: null, shutdown: true, desc: '', ipv6: [], ipv6Enable: false, cdp: true, lldpTx: true, lldpRx: true }; }
  function swPort() { return { mode: 'access', modeSet: false, accessVlan: 1, native: 1, allowed: null, voice: null, shutdown: false, desc: '', portfast: false, encapSet: false, cg: null, cgMode: null, cdp: true, lldpTx: true, lldpRx: true }; }
  function newRouter(host, ports) {
    const d = Object.assign(baseDev('router', host), { staticRoutes: [], ospf: null, ipv6Routing: false });
    (ports || eth(1)).forEach(n => { d.interfaces[n] = rtPort(); });
    return d;
  }
  function newSwitch(host, ports) {
    const d = Object.assign(baseDev('switch', host), { vlans: { 1: 'default' }, needEncap: true });
    (ports || eth(2)).forEach(n => { d.interfaces[n] = swPort(); });
    return d;
  }
  function newPC(host) { return { type: 'pc', hostname: host, ip: null, mask: null, gw: null }; }
  function newPhone(host) { return { type: 'phone', hostname: host, ip: null, mask: null, gw: null }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function emptyState() { return { lab: null, topo: { nodes: {}, links: [] }, devices: {} }; }

  /* ===================== 인터페이스 이름 ===================== */
  const IFTYPES = [['ethernet', 'Ethernet'], ['gigabitethernet', 'GigabitEthernet'], ['fastethernet', 'FastEthernet'], ['loopback', 'Loopback'], ['port-channel', 'Port-channel']];
  function parseIf(str) {
    const m = String(str).replace(/\s+/g, '').match(/^([a-zA-Z-]+)(\d[\d\/\.]*)$/);
    if (!m) return null;
    const t = m[1].toLowerCase();
    const exact = IFTYPES.filter(x => x[0] === t);
    const hits = exact.length ? exact : IFTYPES.filter(x => x[0].startsWith(t));
    if (hits.length !== 1) return null;
    return hits[0][1] + m[2];
  }
  function shortIf(n) { return n.replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Ethernet', 'Et').replace('Loopback', 'Lo').replace('Port-channel', 'Po'); }
  function lowIf(n) { return shortIf(n).replace(/^Et/, 'e').replace(/^Gi/, 'g').replace(/^Fa/, 'f').replace(/^Lo/, 'lo').replace(/^Po/, 'po'); }
  function isPhys(n) { return /^(GigabitEthernet|FastEthernet|Ethernet)\d+\/\d+$/.test(n); }
  function isPo(n) { return /^Port-channel\d+$/.test(n); }
  function baseOf(n) { return n.split('.')[0]; }
  function ifSort(a, b) {
    const rank = n => n.startsWith('Loopback') ? 0 : n.startsWith('Port-channel') ? 3 : 1;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const na = a.match(/\d+/g).map(Number), nb = b.match(/\d+/g).map(Number);
    for (let i = 0; i < Math.max(na.length, nb.length); i++) {
      const x = na[i] === undefined ? -1 : na[i], y = nb[i] === undefined ? -1 : nb[i];
      if (x !== y) return x - y;
    }
    return 0;
  }

  /* ===================== 링크 / 상태 ===================== */
  function links(S) { return S.topo.links; }
  function linkOf(S, id, port) { return links(S).find(l => (l.a[0] === id && l.a[1] === port) || (l.b[0] === id && l.b[1] === port)) || null; }
  function peerOf(l, id, port) { return (l.a[0] === id && l.a[1] === port) ? l.b : l.a; }
  function hostLike(d) { return d.type === 'pc' || d.type === 'phone'; }
  function portAdminUp(S, id, port) {
    const d = S.devices[id];
    if (hostLike(d)) return true;
    const i = d.interfaces[port];
    return !!i && !i.shutdown;
  }
  function linkUp(S, l) { return portAdminUp(S, l.a[0], l.a[1]) && portAdminUp(S, l.b[0], l.b[1]); }
  function hostPort(d) { return d.type === 'phone' ? 'SW' : 'NIC'; }

  // EtherChannel 멤버 상태: P(bundled) I(stand-alone) s(suspended) D(down), 멤버가 아니면 null
  const LACP = ['active', 'passive'], PAGP = ['desirable', 'auto'];
  function cgProto(m) { return LACP.includes(m) ? 'LACP' : PAGP.includes(m) ? 'PAgP' : m === 'on' ? '-' : null; }
  function cgCompatible(a, b) {
    if (a === 'on' || b === 'on') return a === 'on' && b === 'on';
    if (LACP.includes(a) && LACP.includes(b)) return a === 'active' || b === 'active';
    if (PAGP.includes(a) && PAGP.includes(b)) return a === 'desirable' || b === 'desirable';
    return false;
  }
  function sameL2(a, b) {
    const al = x => x.allowed ? x.allowed.join(',') : 'all';
    return a.mode === b.mode && (a.mode === 'trunk' ? (a.native === b.native && al(a) === al(b)) : a.accessVlan === b.accessVlan);
  }
  function memberState(S, id, port) {
    const d = S.devices[id], x = d.interfaces[port];
    if (!x || x.cg == null) return null;
    if (x.shutdown) return 'D';
    const l = linkOf(S, id, port);
    if (!l || !linkUp(S, l)) return 'D';
    const [pd, pp] = peerOf(l, id, port);
    const P = S.devices[pd];
    const px = P.interfaces && P.interfaces[pp];
    if (!px || px.cg == null) return x.cgMode === 'on' ? 'P' : 'I';
    if (!cgCompatible(x.cgMode, px.cgMode)) return x.cgMode === 'on' || px.cgMode === 'on' ? 's' : 'I';
    const sibs = Object.keys(d.interfaces).filter(n => d.interfaces[n].cg === x.cg);
    for (const n of sibs) {
      const l2 = linkOf(S, id, n);
      if (l2 && peerOf(l2, id, n)[0] !== pd) return 's';
    }
    if (!sameL2(x, px)) return 's';
    return 'P';
  }
  function poStatus(S, id, n) {
    const d = S.devices[id], g = +n.replace('Port-channel', '');
    const mem = Object.keys(d.interfaces).filter(k => d.interfaces[k].cg === g);
    if (d.interfaces[n] && d.interfaces[n].shutdown) return 'administratively down';
    return mem.some(k => memberState(S, id, k) === 'P') ? 'up' : 'down';
  }
  function ifStatus(S, id, n) {
    const d = S.devices[id];
    if (hostLike(d)) { const l = linkOf(S, id, hostPort(d)); const up = !!l && linkUp(S, l); return { status: up ? 'up' : 'down', proto: up ? 'up' : 'down' }; }
    const i = d.interfaces[n];
    if (!i) return { status: 'down', proto: 'down' };
    if (isPo(n)) { const st = poStatus(S, id, n); return { status: st, proto: st === 'up' ? 'up' : 'down' }; }
    if (n.includes('.')) {
      if (i.shutdown) return { status: 'administratively down', proto: 'down' };
      return ifStatus(S, id, baseOf(n));
    }
    if (i.shutdown) return { status: 'administratively down', proto: 'down' };
    if (n.startsWith('Loopback')) return { status: 'up', proto: 'up' };
    const l = linkOf(S, id, n);
    if (!l) return { status: 'down', proto: 'down' };
    const up = linkUp(S, l);
    return { status: up ? 'up' : 'down', proto: up ? 'up' : 'down' };
  }
  function isUp(S, id, n) { return ifStatus(S, id, n).proto === 'up'; }
  function l3Ifs(S, id) {
    const d = S.devices[id];
    if (hostLike(d)) return d.ip ? [{ ifn: 'NIC', ip: d.ip, mask: d.mask }] : [];
    if (d.type !== 'router') return [];
    return Object.keys(d.interfaces).filter(n => d.interfaces[n].ip).map(n => ({ ifn: n, ip: d.interfaces[n].ip, mask: d.interfaces[n].mask }));
  }
  function ipOn(S, id, ifn) { const x = l3Ifs(S, id).find(y => y.ifn === ifn); return x ? x.ip : null; }

  /* ===================== L2: 브로드캐스트 도메인 탐색 ===================== */
  function trunkAllows(pi, v) { return !pi.allowed || pi.allowed.includes(v); }
  function swIngress(pi, tag) {
    if (pi.mode === 'trunk') { const v = tag == null ? pi.native : tag; return trunkAllows(pi, v) ? v : null; }
    if (tag == null) return pi.accessVlan;
    if (pi.voice != null && tag === pi.voice) return pi.voice;
    return null;
  }
  function swEgress(pi, v) {
    if (pi.mode === 'trunk') return trunkAllows(pi, v) ? { tag: v === pi.native ? null : v } : null;
    if (pi.accessVlan === v) return { tag: null };
    if (pi.voice != null && pi.voice === v) return { tag: v };
    return null;
  }
  function swForwards(S, id, n) {
    const x = S.devices[id].interfaces[n];
    if (!x || x.shutdown || isPo(n)) return false;
    const ms = memberState(S, id, n);
    return ms === null || ms === 'P' || ms === 'I';
  }
  function segment(S, id, ifn) {
    const d = S.devices[id];
    if (!isUp(S, id, ifn)) return [];
    if (ifn.startsWith('Loopback')) return [];
    let port = ifn, tag = null;
    if (d.type === 'router' && ifn.includes('.')) {
      port = baseOf(ifn); tag = d.interfaces[ifn].encap;
      if (tag == null) return [];
    } else if (hostLike(d)) {
      port = hostPort(d);
      if (d.type === 'phone') {
        const l = linkOf(S, id, 'SW');
        if (l) { const [pd, pp] = peerOf(l, id, 'SW'); const px = S.devices[pd].interfaces && S.devices[pd].interfaces[pp]; if (px && px.voice != null && px.mode !== 'trunk') tag = px.voice; }
      }
    }
    const res = [], seen = new Set();
    const q = [{ dev: id, port, tag, path: [] }];
    while (q.length) {
      const cur = q.shift();
      const l = linkOf(S, cur.dev, cur.port);
      if (!l || !linkUp(S, l)) continue;
      const [pd, pp] = peerOf(l, cur.dev, cur.port);
      const key = pd + '|' + pp + '|' + cur.tag;
      if (seen.has(key)) continue;
      seen.add(key);
      const np = cur.path.concat([{ link: l.id, from: cur.dev, to: pd }]);
      const P = S.devices[pd];
      if (P.type === 'switch') {
        if (!swForwards(S, pd, pp)) continue;
        const v = swIngress(P.interfaces[pp], cur.tag);
        if (v == null || !P.vlans[v]) continue;
        for (const pn of Object.keys(P.interfaces)) {
          if (pn === pp || !swForwards(S, pd, pn)) continue;
          const e = swEgress(P.interfaces[pn], v);
          if (e) q.push({ dev: pd, port: pn, tag: e.tag, path: np });
        }
      } else if (P.type === 'pc') {
        if (cur.tag == null) res.push({ dev: pd, ifn: 'NIC', path: np });
      } else if (P.type === 'phone') {
        if (pp === 'SW') {
          if (cur.tag == null) q.push({ dev: pd, port: 'PC', tag: null, path: np });
          else res.push({ dev: pd, ifn: 'NIC', path: np });
        } else if (cur.tag == null) q.push({ dev: pd, port: 'SW', tag: null, path: np });
      } else {
        for (const n of Object.keys(P.interfaces)) {
          const x = P.interfaces[n];
          if (cur.tag == null && n === pp) res.push({ dev: pd, ifn: n, path: np });
          else if (cur.tag != null && n.startsWith(pp + '.') && x.encap === cur.tag && !x.shutdown) res.push({ dev: pd, ifn: n, path: np });
        }
      }
    }
    return res;
  }

  /* ===================== OSPF ===================== */
  function ospfIfs(S, id) {
    const d = S.devices[id];
    if (d.type !== 'router' || !d.ospf) return [];
    const out = [];
    for (const x of l3Ifs(S, id)) {
      if (!isUp(S, id, x.ifn)) continue;
      const ix = d.interfaces[x.ifn];
      let area = null;
      if (ix.ospfArea && ix.ospfArea.pid === d.ospf.pid) area = ix.ospfArea.area;
      else { const nw = d.ospf.networks.find(n => wildMatch(x.ip, n.ip, n.wild)); if (nw) area = nw.area; }
      if (area !== null) out.push(Object.assign({}, x, { area }));
    }
    return out;
  }
  function routerId(S, id) {
    const d = S.devices[id];
    if (d.ospf && d.ospf.rid) return d.ospf.rid;
    const ifs = l3Ifs(S, id).filter(x => isUp(S, id, x.ifn));
    const lo = ifs.filter(x => x.ifn.startsWith('Loopback'));
    const pool = lo.length ? lo : ifs;
    if (!pool.length) return '0.0.0.0';
    return pool.map(x => x.ip).sort((a, b) => ip2n(b) - ip2n(a))[0];
  }
  function ospfPri(S, id, ifn) { const x = S.devices[id].interfaces[ifn]; return x && x.ospfPri != null ? x.ospfPri : 1; }
  function ospfNeighbors(S, id) {
    const d = S.devices[id];
    if (d.type !== 'router' || !d.ospf) return [];
    const res = [];
    const myRid = routerId(S, id);
    for (const x of ospfIfs(S, id)) {
      if (x.ifn.startsWith('Loopback') || d.ospf.passive.includes(x.ifn)) continue;
      for (const ep of segment(S, id, x.ifn)) {
        const P = S.devices[ep.dev];
        if (P.type !== 'router' || !P.ospf || ep.dev === id) continue;
        const px = ospfIfs(S, ep.dev).find(y => y.ifn === ep.ifn);
        if (!px || P.ospf.passive.includes(px.ifn)) continue;
        if (px.area !== x.area || px.mask !== x.mask || !inNet(px.ip, x.ip, x.mask)) continue;
        const rid = routerId(S, ep.dev);
        if (rid === myRid) continue;
        res.push({ dev: ep.dev, rid, ip: px.ip, ifn: x.ifn, pifn: px.ifn, pri: ospfPri(S, ep.dev, px.ifn) });
      }
    }
    return res;
  }
  // DR/BDR 선출: priority 높은 순 → RID 높은 순, priority 0은 후보 제외
  function drElection(S, id, ifn) {
    const nb = ospfNeighbors(S, id).filter(n => n.ifn === ifn);
    const cands = [{ dev: id, rid: routerId(S, id), pri: ospfPri(S, id, ifn) }].concat(nb.map(n => ({ dev: n.dev, rid: n.rid, pri: n.pri })))
      .filter(c => c.pri > 0)
      .sort((a, b) => b.pri - a.pri || ip2n(b.rid) - ip2n(a.rid));
    return { dr: cands[0] || null, bdr: cands[1] || null, nb };
  }
  function ospfRole(S, id, ifn) {
    const e = drElection(S, id, ifn);
    if (e.dr && e.dr.dev === id) return 'DR';
    if (e.bdr && e.bdr.dev === id) return 'BDR';
    return 'DROTHER';
  }
  function isDR(S, id, ifn) { return ospfRole(S, id, ifn) === 'DR'; }
  function ifCost(S, id, ifn) {
    const x = S.devices[id].interfaces[ifn];
    if (x && x.ospfCost) return x.ospfCost;
    if (/^Ethernet/.test(ifn)) return 10;
    return 1;
  }
  function ospfRoutes(S, id) {
    if (!S.devices[id].ospf) return [];
    const dist = { [id]: 0 }, first = {}, done = new Set(), pq = [id];
    while (pq.length) {
      pq.sort((a, b) => dist[a] - dist[b]);
      const u = pq.shift();
      if (done.has(u)) continue;
      done.add(u);
      for (const nb of ospfNeighbors(S, u)) {
        const nd = dist[u] + ifCost(S, u, nb.ifn);
        if (dist[nb.dev] === undefined || nd < dist[nb.dev]) {
          dist[nb.dev] = nd;
          first[nb.dev] = u === id ? { nh: nb.ip, ifn: nb.ifn } : first[u];
          pq.push(nb.dev);
        }
      }
    }
    const best = {};
    for (const r of Object.keys(dist)) {
      if (r === id) continue;
      for (const x of ospfIfs(S, r)) {
        const lo = x.ifn.startsWith('Loopback');
        const net = lo ? x.ip : netOf(x.ip, x.mask), mask = lo ? '255.255.255.255' : x.mask;
        const k = net + '/' + mask, metric = dist[r] + ifCost(S, r, x.ifn);
        if (!best[k] || metric < best[k].metric) best[k] = { code: 'O', net, mask, nh: first[r].nh, ifn: first[r].ifn, ad: 110, metric };
      }
    }
    return Object.values(best);
  }

  /* ===================== 라우팅 테이블 ===================== */
  function routeTable(S, id) {
    const d = S.devices[id];
    const R = [], conn = [];
    for (const x of l3Ifs(S, id)) {
      if (!isUp(S, id, x.ifn)) continue;
      conn.push({ code: 'C', net: netOf(x.ip, x.mask), mask: x.mask, ifn: x.ifn, ad: 0, metric: 0 });
      if (x.mask !== '255.255.255.255') conn.push({ code: 'L', net: x.ip, mask: '255.255.255.255', ifn: x.ifn, ad: 0, metric: 0 });
    }
    R.push(...conn);
    if (d.type === 'router') {
      for (const s of d.staticRoutes) {
        let ifn = s.ifn;
        if (ifn) { if (!isUp(S, id, ifn)) continue; }
        else {
          const c = conn.find(c => c.code === 'C' && inNet(s.nh, c.net, c.mask));
          if (!c) continue;
          ifn = c.ifn;
        }
        R.push({ code: 'S', net: s.net, mask: s.mask, nh: s.nh || null, ifn, ad: s.ad || 1, metric: 0, viaIf: !!s.ifn });
      }
      R.push(...ospfRoutes(S, id));
    }
    const best = {};
    for (const r of R) { const k = r.net + '/' + r.mask; if (!best[k] || r.ad < best[k].ad) best[k] = r; }
    return Object.values(best);
  }
  function lookup(S, id, dst) {
    const d = S.devices[id];
    if (hostLike(d)) {
      if (!d.ip) return null;
      if (inNet(dst, d.ip, d.mask)) return { ifn: 'NIC', nh: null };
      if (d.gw) return { ifn: 'NIC', nh: d.gw };
      return null;
    }
    if (d.type !== 'router') return null;
    let best = null;
    for (const r of routeTable(S, id)) {
      if (!inNet(dst, r.net, r.mask)) continue;
      if (!best || maskBits(r.mask) > maskBits(best.mask)) best = r;
    }
    return best;
  }
  function owns(S, id, ip) { return l3Ifs(S, id).some(x => x.ip === ip && isUp(S, id, x.ifn)); }

  /* ===================== 패킷 전달 ===================== */
  function deliver(S, src, dst) {
    let cur = src, srcIP = null;
    const moves = [], hopIPs = [];
    for (let ttl = 0; ttl < 20; ttl++) {
      if (owns(S, cur, dst)) return { ok: true, dev: cur, moves, hopIPs, srcIP: srcIP || dst, local: ttl === 0 };
      const r = lookup(S, cur, dst);
      if (!r) return { ok: false, reason: ttl === 0 ? 'noroute' : 'unreach', at: cur, atIP: hopIPs[hopIPs.length - 1] || null, moves, hopIPs, srcIP };
      if (srcIP === null) srcIP = ipOn(S, cur, r.ifn);
      const nh = r.nh || dst;
      const ep = segment(S, cur, r.ifn).find(e => ipOn(S, e.dev, e.ifn) === nh && isUp(S, e.dev, e.ifn));
      if (!ep) return { ok: false, reason: 'timeout', at: cur, moves, hopIPs, srcIP };
      moves.push(...ep.path);
      cur = ep.dev;
      hopIPs.push(nh);
    }
    return { ok: false, reason: 'ttl', moves, hopIPs, srcIP };
  }
  function simPing(S, src, dst) {
    const f = deliver(S, src, dst);
    if (!f.ok) return { ok: false, fwd: f, reason: f.reason, unreachFrom: f.atIP };
    if (f.local) return { ok: true, fwd: f, back: { moves: [] }, local: true, hops: 0 };
    const b = deliver(S, f.dev, f.srcIP);
    return { ok: b.ok, fwd: f, back: b, reason: b.ok ? null : 'timeout', hops: f.hopIPs.length };
  }
  // IPv6: 같은 링크(연결된 프리픽스) 안에서만 ping
  function v6Ifs(S, id) {
    const d = S.devices[id];
    if (d.type !== 'router') return [];
    const out = [];
    for (const n of Object.keys(d.interfaces)) for (const a of (d.interfaces[n].ipv6 || [])) out.push({ ifn: n, a: a.a, len: a.len });
    return out;
  }
  function simPing6(S, src, dst) {
    const dn = v6norm(dst);
    if (!dn) return { ok: false, reason: 'bad', fwd: { moves: [] } };
    if (v6Ifs(S, src).some(x => x.a === dn && isUp(S, src, x.ifn))) return { ok: true, local: true, fwd: { moves: [] }, back: { moves: [] } };
    const o = v6Ifs(S, src).find(x => isUp(S, src, x.ifn) && v6inNet(dn, x.a, x.len));
    if (!o) return { ok: false, reason: 'noroute', fwd: { moves: [] } };
    const ep = segment(S, src, o.ifn).find(e => v6Ifs(S, e.dev).some(y => y.ifn === e.ifn && y.a === dn) && isUp(S, e.dev, e.ifn));
    if (!ep) return { ok: false, reason: 'timeout', fwd: { moves: [] } };
    return { ok: true, fwd: { moves: ep.path }, back: { moves: ep.path.slice().reverse().map(m => ({ link: m.link, from: m.to, to: m.from })) }, hops: 1 };
  }
  function canPing(S, src, dst) { return String(dst).includes(':') ? simPing6(S, src, dst).ok : simPing(S, src, dst).ok; }

  /* ===================== LLDP / CDP ===================== */
  function lldpNeighbors(S, id) {
    const d = S.devices[id];
    if (hostLike(d) || !d.lldp) return [];
    const out = [];
    for (const l of links(S)) {
      let me, other;
      if (l.a[0] === id) { me = l.a; other = l.b; } else if (l.b[0] === id) { me = l.b; other = l.a; } else continue;
      const od = S.devices[other[0]];
      if (hostLike(od) || !od.lldp || !linkUp(S, l)) continue;
      const mx = d.interfaces[me[1]], ox = od.interfaces[other[1]];
      if (!mx.lldpRx || !ox.lldpTx) continue;
      out.push({ dev: other[0], host: od.hostname, local: me[1], port: other[1], type: od.type });
    }
    return out;
  }
  function cdpNeighbors(S, id) {
    const d = S.devices[id];
    if (hostLike(d) || !d.cdp) return [];
    const out = [];
    for (const l of links(S)) {
      let me, other;
      if (l.a[0] === id) { me = l.a; other = l.b; } else if (l.b[0] === id) { me = l.b; other = l.a; } else continue;
      const od = S.devices[other[0]];
      if (od.type === 'pc' || !linkUp(S, l)) continue;
      if (od.type === 'phone') { if (d.interfaces[me[1]].cdp) out.push({ dev: other[0], host: od.hostname, local: me[1], port: 'Port 1', type: 'phone' }); continue; }
      if (!od.cdp || !d.interfaces[me[1]].cdp || !od.interfaces[other[1]].cdp) continue;
      out.push({ dev: other[0], host: od.hostname, local: me[1], port: other[1], type: od.type });
    }
    return out;
  }

  /* ===================== 비밀번호 표현 ===================== */
  const XLAT = 'dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87';
  function enc7(pw) { let s = '08'; for (let i = 0; i < pw.length; i++) s += ('0' + (pw.charCodeAt(i) ^ XLAT.charCodeAt((8 + i) % 53)).toString(16).toUpperCase()).slice(-2); return s; }
  function fakeHash(pw) {
    const al = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    let h = 2166136261, o = '';
    for (let i = 0; i < 26; i++) { h ^= pw.charCodeAt(i % pw.length) + i; h = Math.imul(h, 16777619) >>> 0; o += al[h % 64]; }
    return '$1$' + o.slice(0, 4) + '$' + o.slice(4);
  }
  function showPw(d, pw) { return d.pwEnc ? '7 ' + enc7(pw) : pw; }

  /* ===================== running-config ===================== */
  function fmtVlanList(arr) {
    const a = [...arr].sort((x, y) => x - y), o = [];
    for (let i = 0; i < a.length; i++) {
      let j = i;
      while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
      o.push(j > i ? a[i] + '-' + a[j] : String(a[i]));
      i = j;
    }
    return o.join(',');
  }
  function parseVlanList(s) {
    const o = [];
    for (const part of String(s).split(',')) {
      const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
      if (!m) return null;
      const a = +m[1], b = m[2] ? +m[2] : a;
      if (a < 1 || b > 4094 || a > b) return null;
      for (let v = a; v <= b; v++) o.push(v);
    }
    return [...new Set(o)].sort((x, y) => x - y);
  }
  function configBody(d) {
    const L = ['!', 'version 15.2', d.pwEnc ? 'service password-encryption' : 'no service password-encryption', '!', 'hostname ' + d.hostname, '!'];
    if (d.enableSecret) L.push('enable secret 5 ' + fakeHash(d.enableSecret));
    if (d.enablePassword) L.push('enable password ' + showPw(d, d.enablePassword));
    L.push('!');
    if (!d.domainLookup) L.push('no ip domain-lookup');
    if (d.domainName) L.push('ip domain-name ' + d.domainName);
    if (d.ipv6Routing) L.push('ipv6 unicast-routing');
    if (!d.cdp) L.push('no cdp run');
    L.push('!');
    if (d.type === 'switch') L.push('spanning-tree mode pvst', 'spanning-tree extend system-id', '!');
    for (const n of Object.keys(d.interfaces).sort(ifSort)) {
      const x = d.interfaces[n];
      L.push('interface ' + n);
      if (x.desc) L.push(' description ' + x.desc);
      if (d.type === 'router') {
        if (x.encap != null) L.push(' encapsulation dot1Q ' + x.encap);
        if (x.ip) L.push(' ip address ' + x.ip + ' ' + x.mask); else if (!(x.ipv6 && x.ipv6.length)) L.push(' no ip address');
        if (x.ospfPri != null) L.push(' ip ospf priority ' + x.ospfPri);
        if (x.ospfArea) L.push(' ip ospf ' + x.ospfArea.pid + ' area ' + x.ospfArea.area);
        if (x.ospfCost) L.push(' ip ospf cost ' + x.ospfCost);
        if (x.ipv6Enable) L.push(' ipv6 enable');
        (x.ipv6 || []).forEach(a => L.push(' ipv6 address ' + a.a.toUpperCase() + '/' + a.len));
      } else {
        if (x.encapSet) L.push(' switchport trunk encapsulation dot1q');
        if (x.mode === 'access' && x.accessVlan !== 1) L.push(' switchport access vlan ' + x.accessVlan);
        if (x.native !== 1) L.push(' switchport trunk native vlan ' + x.native);
        if (x.allowed) L.push(' switchport trunk allowed vlan ' + (x.allowed.length ? fmtVlanList(x.allowed) : 'none'));
        if (x.modeSet) L.push(' switchport mode ' + x.mode);
        if (x.voice != null) L.push(' switchport voice vlan ' + x.voice);
        if (x.portfast) L.push(' spanning-tree portfast');
      }
      if (x.cdp === false) L.push(' no cdp enable');
      if (x.lldpTx === false) L.push(' no lldp transmit');
      if (x.lldpRx === false) L.push(' no lldp receive');
      if (x.cg != null) L.push(' channel-group ' + x.cg + ' mode ' + x.cgMode);
      if (x.shutdown) L.push(' shutdown');
      L.push('!');
    }
    if (d.type === 'router') {
      if (d.ospf) {
        L.push('router ospf ' + d.ospf.pid);
        if (d.ospf.rid) L.push(' router-id ' + d.ospf.rid);
        for (const p of d.ospf.passive) L.push(' passive-interface ' + p);
        for (const nw of d.ospf.networks) L.push(' network ' + nw.ip + ' ' + nw.wild + ' area ' + nw.area);
        L.push('!');
      }
      L.push('ip forward-protocol nd');
      for (const s of d.staticRoutes) L.push('ip route ' + s.net + ' ' + s.mask + ' ' + (s.ifn || s.nh) + (s.ad && s.ad !== 1 ? ' ' + s.ad : ''));
      L.push('!');
    }
    if (d.lldp) L.push('lldp run', '!');
    if (d.banner) L.push('banner motd ^C' + d.banner + '^C', '!');
    L.push('line con 0');
    if (d.lines.con.password) L.push(' password ' + showPw(d, d.lines.con.password));
    if (d.lines.con.login) L.push(' login');
    if (d.lines.con.sync) L.push(' logging synchronous');
    L.push('line aux 0', 'line vty 0 4');
    if (d.lines.vty.password) L.push(' password ' + showPw(d, d.lines.vty.password));
    if (d.lines.vty.login) L.push(' login');
    if (d.lines.vty.transport) L.push(' transport input ' + d.lines.vty.transport);
    L.push('!', 'end');
    return L.join('\n');
  }
  function saved(d) { return d.startup != null && d.startup === configBody(d); }

  /* ===================== 세션 ===================== */
  function newSession(S, id) {
    return { S, id, mode: hostLike(S.devices[id]) ? 'pc' : 'user', ifs: [], pending: null, lineType: null, vlan: null, hist: [] };
  }
  function D(s) { return s.S.devices[s.id]; }
  function isMasked(s) { return !!s.pending && (s.pending.type === 'enable' || s.pending.type === 'login'); }
  function prompt(s) {
    const d = D(s);
    if (s.pending) return isMasked(s) ? 'Password: ' : '';
    if (d.type === 'pc') return 'C:\\>';
    if (d.type === 'phone') return d.hostname + '> ';
    const h = d.hostname;
    switch (s.mode) {
      case 'user': return h + '>';
      case 'priv': return h + '#';
      case 'config': return h + '(config)#';
      case 'if':
        if (s.ifs.length > 1 || s.range) return h + '(config-if-range)#';
        return h + (s.ifs[0] && s.ifs[0].includes('.') ? '(config-subif)#' : '(config-if)#');
      case 'router': return h + '(config-router)#';
      case 'line': return h + '(config-line)#';
      case 'vlan': return h + '(config-vlan)#';
    }
    return h + '>';
  }
  function res() { return { out: [], stream: [], anims: [], logs: {}, masked: false, clear: false }; }
  function boot(s) {
    const r = res();
    const d = D(s);
    if (d.type === 'pc') { r.out.push('Packet Tracer PC Command Line 1.0', "명령 목록은 'help' 를 입력하세요.", ''); return r; }
    if (d.type === 'phone') { r.out.push('IP Phone (간이 콘솔)', "명령 목록은 'help' 를 입력하세요.", ''); return r; }
    r.out.push('', 'Press RETURN to get started!', '');
    s.pending = { type: 'return' };
    return r;
  }

  /* ===================== 명령어 문법 ===================== */
  const HELP = {
    enable: 'Turn on privileged commands', disable: 'Turn off privileged commands', exit: 'Exit from the EXEC / current mode',
    logout: 'Exit from the EXEC', quit: 'Exit from the EXEC', end: 'Exit to privileged EXEC mode', ping: 'Send echo messages', traceroute: 'Trace route to destination',
    show: 'Show running system information', configure: 'Enter configuration mode', terminal: 'Configure from the terminal',
    copy: 'Copy from one file to another', write: 'Write running configuration to memory', erase: 'Erase a filesystem',
    reload: 'Halt and perform a cold restart', 'running-config': 'Current operating configuration', 'startup-config': 'Contents of startup configuration',
    memory: 'Write to NV memory', ip: 'IP information', ipv6: 'IPv6 information', interface: 'Select an interface to configure', interfaces: 'Interface status and configuration',
    brief: 'Brief summary', route: 'IP routing table / Establish static routes', version: 'System hardware and software status',
    vlan: 'VLAN commands', cdp: 'CDP information', lldp: 'LLDP information', neighbors: 'Neighbor entries', ospf: 'OSPF information / Open Shortest Path First (OSPF)',
    neighbor: 'Neighbor list', protocols: 'IP routing protocol process parameters and statistics', history: 'Display the session command history',
    clock: 'Display the system clock', trunk: 'Show interface trunk information', switchport: 'Set/show switching mode characteristics', etherchannel: 'EtherChannel information',
    summary: 'One-line summary per channel-group', status: 'Show interface line status', hostname: 'Set system\'s network name',
    secret: 'Assign the privileged level secret', password: 'Assign the password', service: 'Modify use of network based services',
    'password-encryption': 'Encrypt system passwords', banner: 'Define a login banner', motd: 'Set Message of the Day banner',
    'domain-lookup': 'Enable IP Domain Name System hostname translation', 'domain-name': 'Define the default domain name',
    line: 'Configure a terminal line', console: 'Primary terminal line', vty: 'Virtual terminal', router: 'Enable a routing process',
    no: 'Negate a command or set its defaults', do: 'To run exec commands in config mode', range: 'interface range command',
    address: 'Set the IP address of an interface', shutdown: 'Shutdown the selected interface', description: 'Interface specific description',
    encapsulation: 'Set encapsulation type', dot1q: 'IEEE 802.1Q', negotiate: 'Device will negotiate trunking encapsulation with peer',
    mode: 'Set mode of the interface', access: 'Set access mode characteristics',
    allowed: 'Set allowed VLAN characteristics when interface is in trunking mode', native: 'Set trunking native characteristics when interface is in trunking mode',
    voice: 'Voice appliance attributes', network: 'Enable routing on an IP network', area: 'Set the OSPF area ID', 'router-id': 'router-id for this OSPF process',
    'passive-interface': 'Suppress routing updates on an interface', priority: 'Router priority', cost: 'Interface cost', login: 'Enable password checking', name: 'Ascii name of the VLAN',
    'spanning-tree': 'Spanning Tree Subsystem', portfast: 'Enable an interface to move directly to forwarding on link up',
    logging: 'Modify message logging facilities', synchronous: 'Synchronized message output', 'exec-timeout': 'Set the EXEC timeout',
    transport: 'Define transport protocols for line', input: 'Define which protocols to use', nonegotiate: 'Device will not engage in negotiation protocol',
    'channel-group': 'Etherchannel/port bundling configuration',
    full: 'Force full duplex operation', half: 'Force half-duplex operation', lacp: 'Prepare interface for LACP protocol', pagp: 'Prepare interface for PAgP protocol',
    '10': 'Force 10 Mbps operation', '100': 'Force 100 Mbps operation', '1000': 'Force 1000 Mbps operation',
    active: 'Enable LACP unconditionally', passive: 'Enable LACP only if a LACP device is detected', desirable: 'Enable PAgP unconditionally', auto: 'Enable PAgP only if a PAgP device is detected', on: 'Enable Etherchannel only', 'channel-protocol': 'Select the channel protocol (LACP, PAgP)',
    run: 'Enable protocol globally', transmit: 'Enable LLDP transmission on interface', receive: 'Enable LLDP reception on interface',
    'unicast-routing': 'Enable unicast routing', 'mac-address-table': 'MAC forwarding table', mac: 'MAC configuration', 'address-table': 'MAC forwarding table', arp: 'ARP table',
  };
  // 앞 단어에 따라 설명이 달라지는 키워드
  const HELP_CTX = {
    'dynamic auto': 'Set trunking mode dynamic negotiation parameter to AUTO', 'dynamic desirable': 'Set trunking mode dynamic negotiation parameter to DESIRABLE',
    'mode access': 'Set trunking mode to ACCESS unconditionally', 'mode trunk': 'Set trunking mode to TRUNK unconditionally', 'mode dynamic': 'Set trunking mode to dynamically negotiate access or trunk mode',
    'duplex auto': 'Enable AUTO duplex configuration', 'speed auto': 'Enable AUTO speed configuration',
  };
  const PARAM_HELP = { IP: 'A.B.C.D', NUM: '<number>', WORD: 'WORD', LINE: 'LINE', IF: 'Interface (예: e0/0, lo0, po10)' };
  function isParam(p) { return /^[A-Z]+$/.test(p); }
  function paramOK(p, t) {
    if (p === 'IP') return isIP(t);
    if (p === 'NUM') return /^\d+$/.test(t);
    return true;
  }
  function tokenize(line) { const o = []; const re = /\S+/g; let m; while ((m = re.exec(line))) o.push({ t: m[0], i: m.index }); return o; }

  function matchCore(G, toks) {
    let cands = G.map(e => ({ e, pat: e.p.split(' '), args: [] }));
    const rest = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i], tl = t.toLowerCase();
      const live = cands.filter(c => i < c.pat.length);
      const kw = live.filter(c => !isParam(c.pat[i]) && c.pat[i].startsWith(tl));
      let next;
      if (kw.length) {
        const exact = kw.filter(c => c.pat[i] === tl);
        if (exact.length) next = exact;
        else {
          if (new Set(kw.map(c => c.pat[i])).size > 1) return { err: 'ambiguous', pos: i, cands: [] };
          next = kw;
        }
      } else {
        next = [];
        for (const c of live) {
          const p = c.pat[i];
          if (!isParam(p) || !paramOK(p, t)) continue;
          if (p === 'LINE' || p === 'IF') rest.push({ e: c.e, args: c.args.concat([toks.slice(i).join(' ')]) });
          else next.push({ e: c.e, pat: c.pat, args: c.args.concat([t]) });
        }
      }
      if (!next.length) {
        if (rest.length) return { ok: true, entry: rest[0].e, args: rest[0].args, cands: [] };
        return { err: 'invalid', pos: i, cands: [] };
      }
      cands = next;
    }
    const complete = cands.filter(c => c.pat.length === toks.length);
    if (complete.length) return { ok: true, entry: complete[0].e, args: complete[0].args, cands };
    if (rest.length) return { ok: true, entry: rest[0].e, args: rest[0].args, cands };
    if (cands.length) return { err: 'incomplete', pos: toks.length, cands };
    return { err: 'invalid', pos: toks.length, cands };
  }

  const GCACHE = {};
  function grammar(mode, type) {
    const k = mode + '|' + type;
    if (!GCACHE[k]) GCACHE[k] = buildGrammar(mode, type);
    return GCACHE[k];
  }

  /* ===================== show 명령 ===================== */
  function out(r, ...lines) { r.out.push(...lines); }
  function invalid(r) { out(r, '% Invalid input detected.'); }

  function showIpIntBrief(s, r) {
    const S = s.S, d = D(s);
    out(r, 'Interface              IP-Address      OK? Method Status                Protocol');
    for (const n of Object.keys(d.interfaces).sort(ifSort)) {
      const x = d.interfaces[n], st = ifStatus(S, s.id, n);
      out(r, pad(n, 23) + pad(x.ip || 'unassigned', 16) + 'YES ' + pad(x.ip ? 'manual' : 'unset', 7) + pad(st.status, 22) + st.proto);
    }
  }
  function linkLocal(id, n) {
    let h = 0; for (const ch of id + n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 'fe80::a8bb:ccff:fe' + ((h >>> 8) & 0xff).toString(16).padStart(2, '0') + ':' + (h & 0xffff).toString(16);
  }
  function showIpv6IntBrief(s, r) {
    const S = s.S, d = D(s);
    for (const n of Object.keys(d.interfaces).sort(ifSort)) {
      const x = d.interfaces[n], st = ifStatus(S, s.id, n);
      out(r, pad(n, 23) + '[' + st.status + '/' + st.proto + ']');
      const v6 = x.ipv6 || [];
      if (x.ipv6Enable || v6.length) {
        out(r, '    ' + linkLocal(s.id, n).toUpperCase());
        v6.forEach(a => out(r, '    ' + a.a.toUpperCase()));
      } else out(r, '    unassigned');
    }
  }
  function classful(net) { const f = ip2n(net) >>> 24; const m = f < 128 ? 8 : f < 192 ? 16 : 24; return { net: n2ip(andIP(net, len2mask(m))), bits: m }; }
  function showIpRoute(s, r) {
    const S = s.S;
    out(r, 'Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP',
      '       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area',
      '       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2',
      '       E1 - OSPF external type 1, E2 - OSPF external type 2',
      '       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2',
      '       * - candidate default, U - per-user static route, o - ODR', '');
    const rt = routeTable(S, s.id);
    const def = rt.find(x => x.net === '0.0.0.0' && x.mask === '0.0.0.0');
    out(r, def ? 'Gateway of last resort is ' + (def.nh || '0.0.0.0') + ' to network 0.0.0.0' : 'Gateway of last resort is not set', '');
    const groups = {};
    for (const x of rt) {
      if (x === def) continue;
      const c = classful(x.net);
      (groups[c.net] = groups[c.net] || { c, items: [] }).items.push(x);
    }
    const keys = Object.keys(groups).sort((a, b) => ip2n(a) - ip2n(b));
    const line = x => {
      const code = pad(x.code + (x === def ? '*' : ''), 9);
      const pfx = x.net + '/' + maskBits(x.mask);
      if (x.code === 'C' || x.code === 'L') return code + pfx + ' is directly connected, ' + x.ifn;
      if (x.code === 'S' && x.viaIf && !x.nh) return code + pfx + ' is directly connected, ' + x.ifn;
      if (x.code === 'S') return code + pfx + ' [' + x.ad + '/0] via ' + x.nh;
      return code + pfx + ' [110/' + x.metric + '] via ' + x.nh + ', 00:0' + (1 + (x.metric % 8)) + ':1' + (x.metric % 10) + ', ' + x.ifn;
    };
    for (const k of keys) {
      const g = groups[k];
      g.items.sort((a, b) => ip2n(a.net) - ip2n(b.net) || maskBits(a.mask) - maskBits(b.mask));
      const masks = new Set(g.items.map(x => x.mask));
      const bits = g.items[0] ? maskBits(g.items[0].mask) : 0;
      if (masks.size > 1) out(r, '      ' + k + '/' + g.c.bits + ' is variably subnetted, ' + g.items.length + ' subnets, ' + masks.size + ' masks');
      else if (bits !== g.c.bits) out(r, '      ' + k + '/' + bits + ' is subnetted, ' + g.items.length + ' subnets');
      for (const x of g.items) out(r, line(x));
    }
    if (def) out(r, line(def).replace(/^S\s+/, 'S*       '));
  }
  function showOspfNbr(s, r) {
    const S = s.S, d = D(s);
    if (!d.ospf) return;
    out(r, '', 'Neighbor ID     Pri   State           Dead Time   Address         Interface');
    ospfNeighbors(S, s.id).forEach((n, i) => {
      const e = drElection(S, s.id, n.ifn);
      const myRole = ospfRole(S, s.id, n.ifn);
      let st;
      if (e.dr && e.dr.dev === n.dev) st = 'FULL/DR';
      else if (e.bdr && e.bdr.dev === n.dev) st = 'FULL/BDR';
      else st = (myRole === 'DR' || myRole === 'BDR') ? 'FULL/DROTHER' : '2WAY/DROTHER';
      out(r, pad(n.rid, 16) + padL(String(n.pri), 3) + '   ' + pad(st, 16) + pad('00:00:3' + (i * 3 + 2) % 10, 12) + pad(n.ip, 16) + n.ifn);
    });
  }
  function showOspfIntBrief(s, r) {
    const S = s.S, d = D(s);
    if (!d.ospf) return;
    out(r, 'Interface    PID   Area            IP Address/Mask    Cost  State Nbrs F/C');
    for (const x of ospfIfs(S, s.id)) {
      const lo = x.ifn.startsWith('Loopback');
      const nb = ospfNeighbors(S, s.id).filter(n => n.ifn === x.ifn).length;
      const st = lo ? 'LOOP' : ospfRole(S, s.id, x.ifn);
      out(r, pad(shortIf(x.ifn), 13) + pad(d.ospf.pid, 6) + pad(x.area, 16) + pad(x.ip + '/' + maskBits(x.mask), 19) + pad(ifCost(S, s.id, x.ifn), 6) + pad(st, 6) + nb + '/' + nb);
    }
  }
  function showOspfInt(s, r, which) {
    const S = s.S, d = D(s);
    if (!d.ospf) return;
    let list = ospfIfs(S, s.id);
    if (which) { const n = parseIf(which); list = list.filter(x => x.ifn === n); }
    for (const x of list) {
      const e = drElection(S, s.id, x.ifn);
      const lo = x.ifn.startsWith('Loopback');
      out(r, x.ifn + ' is up, line protocol is up', '  Internet Address ' + x.ip + '/' + maskBits(x.mask) + ', Area ' + x.area + ', Attached via ' + (d.interfaces[x.ifn].ospfArea ? 'Interface Enable' : 'Network Statement'),
        '  Process ID ' + d.ospf.pid + ', Router ID ' + routerId(S, s.id) + ', Network Type ' + (lo ? 'LOOPBACK' : 'BROADCAST') + ', Cost: ' + ifCost(S, s.id, x.ifn));
      if (lo) { out(r, '  Loopback interface is treated as a stub Host'); continue; }
      const nbIp = dev => (e.nb.find(n => n.dev === dev) || {}).ip;
      out(r, '  Transmit Delay is 1 sec, State ' + ospfRole(S, s.id, x.ifn) + ', Priority ' + ospfPri(S, s.id, x.ifn));
      if (e.dr) out(r, '  Designated Router (ID) ' + e.dr.rid + ', Interface address ' + (e.dr.dev === s.id ? x.ip : nbIp(e.dr.dev)));
      if (e.bdr) out(r, '  Backup Designated router (ID) ' + e.bdr.rid + ', Interface address ' + (e.bdr.dev === s.id ? x.ip : nbIp(e.bdr.dev)));
      out(r, '  Timer intervals configured, Hello 10, Dead 40, Wait 40, Retransmit 5',
        '  Neighbor Count is ' + e.nb.length + ', Adjacent neighbor count is ' + e.nb.length);
      if (d.ospf.passive.includes(x.ifn)) out(r, '  No Hellos (Passive interface)');
    }
  }
  function showProtocols(s, r) {
    const d = D(s);
    if (!d.ospf) { out(r, '*** IP Routing is NSF aware ***', ''); return; }
    out(r, '*** IP Routing is NSF aware ***', '', 'Routing Protocol is "ospf ' + d.ospf.pid + '"',
      '  Outgoing update filter list for all interfaces is not set', '  Incoming update filter list for all interfaces is not set',
      '  Router ID ' + routerId(s.S, s.id), '  Number of areas in this router is 1. 1 normal 0 stub 0 nssa', '  Maximum path: 4', '  Routing for Networks:');
    for (const nw of d.ospf.networks) out(r, '    ' + nw.ip + ' ' + nw.wild + ' area ' + nw.area);
    const ifEn = Object.keys(d.interfaces).filter(n => d.interfaces[n].ospfArea);
    if (ifEn.length) { out(r, '  Routing on Interfaces Configured Explicitly (Area ' + d.interfaces[ifEn[0]].ospfArea.area + '):'); ifEn.forEach(n => out(r, '    ' + n)); }
    if (d.ospf.passive.length) { out(r, '  Passive Interface(s):'); d.ospf.passive.forEach(p => out(r, '    ' + p)); }
    out(r, '  Routing Information Sources:', '    Gateway         Distance      Last Update');
    for (const n of ospfNeighbors(s.S, s.id)) out(r, '    ' + pad(n.rid, 16) + pad('110', 14) + '00:01:12');
    out(r, '  Distance: (default is 110)');
  }
  function vlanName(d, v) { return d.vlans[v] || ''; }
  function showVlanBrief(s, r) {
    const d = D(s);
    out(r, '', 'VLAN Name                             Status    Ports', '---- -------------------------------- --------- -------------------------------');
    for (const v of Object.keys(d.vlans).map(Number).sort((a, b) => a - b)) {
      const ports = Object.keys(d.interfaces).sort(ifSort).filter(n => {
        const x = d.interfaces[n];
        if (isPo(n) || x.mode !== 'access') return false;
        if (x.cg != null && memberState(s.S, s.id, n) === 'P') return false;
        return x.accessVlan === v || x.voice === v;
      }).map(shortIf);
      const head = pad(v, 5) + pad(d.vlans[v], 33) + pad('active', 10);
      if (!ports.length) { out(r, head); continue; }
      for (let i = 0; i < ports.length; i += 4) out(r, (i === 0 ? head : ' '.repeat(48)) + ports.slice(i, i + 4).join(', ') + (i + 4 < ports.length ? ',' : ''));
    }
    out(r, '1002 fddi-default                     act/unsup ', '1003 token-ring-default               act/unsup ',
      '1004 fddinet-default                  act/unsup ', '1005 trnet-default                    act/unsup ');
  }
  function trunkPorts(s) {
    const S = s.S, d = D(s);
    return Object.keys(d.interfaces).sort(ifSort).filter(n => {
      const x = d.interfaces[n];
      if (x.mode !== 'trunk') return false;
      if (isPo(n)) return isUp(S, s.id, n);
      if (x.cg != null && memberState(S, s.id, n) === 'P') return false;
      return isUp(S, s.id, n);
    });
  }
  function showTrunk(s, r) {
    const d = D(s);
    const tr = trunkPorts(s);
    if (!tr.length) return;
    const act = n => Object.keys(d.vlans).map(Number).filter(v => trunkAllows(d.interfaces[n], v));
    out(r, '', 'Port        Mode             Encapsulation  Status        Native vlan');
    tr.forEach(n => out(r, pad(shortIf(n), 12) + pad('on', 17) + pad('802.1q', 15) + pad('trunking', 14) + d.interfaces[n].native));
    out(r, '', 'Port        Vlans allowed on trunk');
    tr.forEach(n => out(r, pad(shortIf(n), 12) + (d.interfaces[n].allowed ? (d.interfaces[n].allowed.length ? fmtVlanList(d.interfaces[n].allowed) : 'none') : '1-4094')));
    out(r, '', 'Port        Vlans allowed and active in management domain');
    tr.forEach(n => out(r, pad(shortIf(n), 12) + (act(n).length ? fmtVlanList(act(n)) : 'none')));
    out(r, '', 'Port        Vlans in spanning tree forwarding state and not pruned');
    tr.forEach(n => out(r, pad(shortIf(n), 12) + (act(n).length ? fmtVlanList(act(n)) : 'none')));
  }
  function showSwitchport(s, r, which) {
    const d = D(s);
    let list = Object.keys(d.interfaces).sort(ifSort);
    if (which) { const n = parseIf(which); if (!n || !d.interfaces[n]) { invalid(r); return; } list = [n]; }
    for (const n of list) {
      const x = d.interfaces[n];
      const adm = x.modeSet ? (x.mode === 'trunk' ? 'trunk' : 'static access') : 'dynamic auto';
      const oper = !isUp(s.S, s.id, n) ? 'down' : x.mode === 'trunk' ? 'trunk' : 'static access';
      out(r, 'Name: ' + shortIf(n), 'Switchport: Enabled', 'Administrative Mode: ' + adm, 'Operational Mode: ' + oper,
        'Administrative Trunking Encapsulation: ' + (x.encapSet ? 'dot1q' : 'negotiate'), 'Negotiation of Trunking: ' + (x.modeSet && x.mode === 'trunk' ? 'On' : 'Off'),
        'Access Mode VLAN: ' + x.accessVlan + ' (' + (vlanName(d, x.accessVlan) || 'Inactive') + ')',
        'Trunking Native Mode VLAN: ' + x.native + ' (' + (vlanName(d, x.native) || 'Inactive') + ')',
        'Voice VLAN: ' + (x.voice != null ? x.voice + ' (' + (vlanName(d, x.voice) || 'Inactive') + ')' : 'none'),
        'Trunking VLANs Enabled: ' + (x.allowed ? (x.allowed.length ? fmtVlanList(x.allowed) : 'NONE') : 'ALL'), '');
    }
  }
  function showEtherSummary(s, r) {
    const S = s.S, d = D(s);
    const groups = [...new Set(Object.values(d.interfaces).filter(x => x.cg != null).map(x => x.cg))].sort((a, b) => a - b);
    out(r, 'Flags:  D - down        P - bundled in port-channel', '        I - stand-alone s - suspended', '        H - Hot-standby (LACP only)',
      '        R - Layer3      S - Layer2', '        U - in use      N - not in use, no aggregation', '        f - failed to allocate aggregator', '',
      '        M - not in use, minimum links not met', '        u - unsuitable for bundling', '        w - waiting to be aggregated', '        d - default port', '',
      'Number of channel-groups in use: ' + groups.length, 'Number of aggregators:           ' + groups.length, '',
      'Group  Port-channel  Protocol    Ports', '------+-------------+-----------+-----------------------------------------------');
    for (const g of groups) {
      const mem = Object.keys(d.interfaces).sort(ifSort).filter(n => d.interfaces[n].cg === g);
      const proto = cgProto(d.interfaces[mem[0]].cgMode);
      const up = poStatus(S, s.id, 'Port-channel' + g) === 'up';
      out(r, pad(g, 7) + pad('Po' + g + '(S' + (up ? 'U' : 'D') + ')', 16) + pad(proto, 10) + mem.map(n => pad(shortIf(n) + '(' + memberState(S, s.id, n) + ')', 12)).join(''));
    }
  }
  function showLldpNbr(s, r) {
    const d = D(s);
    if (!d.lldp) { out(r, '% LLDP is not enabled'); return; }
    const nb = lldpNeighbors(s.S, s.id);
    out(r, 'Capability codes:', '    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device', '    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other', '',
      'Device ID           Local Intf     Hold-time  Capability      Port ID');
    nb.forEach(n => out(r, pad(n.host, 20) + pad(shortIf(n.local), 15) + pad('120', 11) + pad(n.type === 'router' ? 'R' : 'B', 16) + shortIf(n.port)));
    out(r, '', 'Total entries displayed: ' + nb.length);
  }
  function showLldpInt(s, r) {
    const d = D(s);
    if (!d.lldp) { out(r, '% LLDP is not enabled'); return; }
    for (const n of Object.keys(d.interfaces).sort(ifSort)) {
      if (!isPhys(n)) continue;
      const x = d.interfaces[n];
      out(r, '', n + ':', '    Tx: ' + (x.lldpTx ? 'enabled' : 'disabled'), '    Rx: ' + (x.lldpRx ? 'enabled' : 'disabled'),
        '    Tx state: ' + (x.lldpTx ? 'IDLE' : 'INIT'), '    Rx state: ' + (x.lldpRx ? 'WAIT FOR FRAME' : 'INIT'));
    }
  }
  function showCdp(s, r) {
    const d = D(s);
    if (!d.cdp) { out(r, '% CDP is not enabled'); return; }
    const nb = cdpNeighbors(s.S, s.id);
    out(r, 'Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge',
      '                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone', '',
      'Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID');
    nb.forEach((n, i) => out(r, pad(n.host, 17) + pad(shortIf(n.local), 18) + pad(String(150 + (i * 7) % 30), 11) +
      pad(n.type === 'router' ? 'R B' : n.type === 'phone' ? 'H P' : 'R S I', 12) + pad(n.type === 'phone' ? 'IP Phone' : 'Linux Uni', 10) + (n.type === 'phone' ? n.port : shortIf(n.port))));
    out(r, '', 'Total cdp entries displayed : ' + nb.length);
  }
  function showCdpInt(s, r) {
    const d = D(s);
    if (!d.cdp) { out(r, '% CDP is not enabled'); return; }
    for (const n of Object.keys(d.interfaces).sort(ifSort)) {
      if (!isPhys(n) || !d.interfaces[n].cdp) continue;
      const st = ifStatus(s.S, s.id, n);
      out(r, n + ' is ' + st.status + ', line protocol is ' + st.proto, '  Encapsulation ARPA', '  Sending CDP packets every 60 seconds', '  Holdtime is 180 seconds');
    }
  }
  function fakeMac(seed) {
    let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 'aabb.cc' + ('0' + (h % 255).toString(16)).slice(-2) + '.' + ('000' + ((h >>> 8) % 0xffff).toString(16)).slice(-4);
  }
  function showMac(s, r) {
    const S = s.S, d = D(s);
    out(r, '          Mac Address Table', '-------------------------------------------', '', 'Vlan    Mac Address       Type        Ports', '----    -----------       --------    -----');
    for (const l of links(S)) {
      let me = null, other = null;
      if (l.a[0] === s.id) { me = l.a; other = l.b; } else if (l.b[0] === s.id) { me = l.b; other = l.a; } else continue;
      if (!linkUp(S, l)) continue;
      const pi = d.interfaces[me[1]];
      const v = pi.mode === 'trunk' ? pi.native : pi.accessVlan;
      const port = pi.cg != null && memberState(S, s.id, me[1]) === 'P' ? 'Po' + pi.cg : shortIf(me[1]);
      out(r, pad(' ' + padL(v, 3), 8) + pad(fakeMac(other[0] + other[1]), 18) + pad('DYNAMIC', 12) + port);
    }
  }
  function showRun(s, r) {
    const body = configBody(D(s));
    out(r, 'Building configuration...', '', 'Current configuration : ' + body.length + ' bytes', ...body.split('\n'));
  }
  function showStart(s, r) {
    const d = D(s);
    if (!d.startup) { out(r, 'startup-config is not present'); return; }
    out(r, 'Using ' + d.startup.length + ' out of 262144 bytes', ...d.startup.split('\n'));
  }
  function showVersion(s, r) {
    const d = D(s);
    out(r, 'Cisco IOS Software, Linux Software (' + (d.type === 'router' ? 'I86BI_LINUX-ADVENTERPRISEK9-M' : 'I86BI_LINUXL2-ADVENTERPRISEK9-M') + '), Version 15.2, DEVELOPMENT TEST SOFTWARE', '',
      d.hostname + ' uptime is 1 hour, 12 minutes', '', Object.keys(d.interfaces).filter(isPhys).length + ' Ethernet interfaces', '', 'Configuration register is 0x0');
  }
  function showIntDetail(s, r, ifname) {
    const S = s.S, d = D(s);
    const list = ifname ? [parseIf(ifname)] : Object.keys(d.interfaces).sort(ifSort);
    for (const n of list) {
      const x = n && d.interfaces[n];
      if (!x) { invalid(r); return; }
      const st = ifStatus(S, s.id, n);
      out(r, n + ' is ' + st.status + ', line protocol is ' + st.proto + (st.status === 'down' && d.type === 'switch' ? ' (notconnect)' : ''),
        '  Hardware is ' + (n.startsWith('Loopback') ? 'Loopback' : isPo(n) ? 'EtherChannel' : 'AmdP2') + ', address is ' + fakeMac(s.id + n));
      if (x.desc) out(r, '  Description: ' + x.desc);
      if (x.ip) out(r, '  Internet address is ' + x.ip + '/' + maskBits(x.mask));
      out(r, '  MTU 1500 bytes, BW ' + (n.startsWith('Loop') ? '8000000' : '10000') + ' Kbit/sec, DLY 1000 usec,', '     reliability 255/255, txload 1/255, rxload 1/255');
      if (x.encap != null) out(r, '  Encapsulation 802.1Q Virtual LAN, Vlan ID ' + x.encap);
      else out(r, '  Encapsulation ARPA, loopback not set');
      if (isPo(n)) {
        const g = +n.replace('Port-channel', '');
        const mem = Object.keys(d.interfaces).filter(k => d.interfaces[k].cg === g && memberState(S, s.id, k) === 'P');
        out(r, '  Members in this channel: ' + mem.map(shortIf).join(' '));
      }
    }
  }
  function showIntStatus(s, r) {
    const S = s.S, d = D(s);
    out(r, '', 'Port      Name               Status       Vlan       Duplex  Speed Type');
    for (const n of Object.keys(d.interfaces).sort(ifSort)) {
      const x = d.interfaces[n], st = ifStatus(S, s.id, n);
      const status = st.status === 'up' ? 'connected' : st.status === 'administratively down' ? 'disabled' : 'notconnect';
      out(r, pad(shortIf(n), 10) + pad(x.desc || '', 19) + pad(status, 13) + pad(x.mode === 'trunk' ? 'trunk' : x.accessVlan, 11) + pad('auto', 8) + pad('auto', 6) + 'unknown');
    }
  }
  const ARP = new Set();
  function showArp(s, r) {
    const S = s.S;
    out(r, 'Protocol  Address          Age (min)  Hardware Addr   Type   Interface');
    for (const x of l3Ifs(S, s.id)) {
      if (!isUp(S, s.id, x.ifn)) continue;
      out(r, 'Internet  ' + pad(x.ip, 17) + pad('-', 11) + pad(fakeMac(s.id + x.ifn), 16) + 'ARPA   ' + x.ifn);
      if (x.ifn.startsWith('Loopback')) continue;
      for (const ep of segment(S, s.id, x.ifn)) {
        const ip = ipOn(S, ep.dev, ep.ifn);
        if (ip && ARP.has(s.id + '|' + ip)) out(r, 'Internet  ' + pad(ip, 17) + pad('0', 11) + pad(fakeMac(ep.dev + ep.ifn), 16) + 'ARPA   ' + x.ifn);
      }
    }
  }
  function arpLearn(src, p) {
    let first = false;
    (p.fwd.hopIPs || []).forEach(ip => { const k = src + '|' + ip; if (!ARP.has(k)) { ARP.add(k); first = true; } });
    return first;
  }
  function pushAnim(r, p) {
    const mv = p.fwd ? p.fwd.moves : [];
    if (mv.length || (p.back && p.back.moves.length)) r.anims.push({ fwd: mv, back: p.back ? p.back.moves : [], ok: p.ok });
  }
  function cmdPing(s, a, r) {
    const S = s.S, dst = a[a.length - 1];
    if (dst.includes(':')) return cmdPing6(s, dst, r);
    if (!isIP(dst)) { out(r, '% Unrecognized host or address, or protocol not running.'); return; }
    const p = simPing(S, s.id, dst);
    out(r, 'Type escape sequence to abort.', 'Sending 5, 100-byte ICMP Echos to ' + dst + ', timeout is 2 seconds:');
    let chars;
    if (p.ok) chars = (!p.local && arpLearn(s.id, p)) ? '.!!!!' : '!!!!!';
    else chars = p.reason === 'unreach' ? 'U.U.U' : '.....';
    for (const c of chars) r.stream.push({ t: c, d: c === '!' ? 120 : 500 });
    const okN = [...chars].filter(c => c === '!').length;
    r.stream.push({ t: '\nSuccess rate is ' + (okN * 20) + ' percent (' + okN + '/5)' + (okN ? ', round-trip min/avg/max = 1/1/' + (2 + (p.hops || 0)) + ' ms' : '') + '\n', d: 50 });
    pushAnim(r, p);
  }
  function cmdPing6(s, dst, r) {
    const dn = v6norm(dst);
    if (!dn) { out(r, '% Unrecognized host or address, or protocol not running.'); return; }
    const p = simPing6(s.S, s.id, dn);
    if (p.reason === 'noroute') { out(r, '% No valid route for destination'); return; }
    out(r, 'Type escape sequence to abort.', 'Sending 5, 100-byte ICMP Echos to ' + dn.toUpperCase() + ', timeout is 2 seconds:');
    const chars = p.ok ? '!!!!!' : '.....';
    for (const c of chars) r.stream.push({ t: c, d: c === '!' ? 120 : 500 });
    r.stream.push({ t: '\nSuccess rate is ' + (p.ok ? 100 : 0) + ' percent (' + (p.ok ? 5 : 0) + '/5)' + (p.ok ? ', round-trip min/avg/max = 1/1/2 ms' : '') + '\n', d: 50 });
    pushAnim(r, p);
  }
  function cmdTrace(s, a, r) {
    const S = s.S, dst = a[0];
    if (!isIP(dst)) { out(r, '% Unrecognized host or address, or protocol not running.'); return; }
    const f = deliver(S, s.id, dst);
    out(r, 'Type escape sequence to abort.', 'Tracing the route to ' + dst, 'VRF info: (vrf in name/id, vrf out name/id)');
    f.hopIPs.forEach((ip, i) => r.stream.push({ t: '  ' + (i + 1) + ' ' + ip + ' ' + (i + 1) + ' msec 0 msec ' + (i + 1) + ' msec\n', d: 300 }));
    if (!f.ok) { const n = f.hopIPs.length; for (let i = 1; i <= 3; i++) r.stream.push({ t: '  ' + (n + i) + '  *  *  * \n', d: 700 }); r.stream.push({ t: '(이후 응답 없음 - 추적을 중단합니다)\n', d: 50 }); }
    pushAnim(r, simPing(S, s.id, dst));
  }

  // ---- enable/exit 처리 ----
  function doExitUser(s, r) {
    const d = D(s);
    s.mode = 'user'; s.ifs = [];
    out(r, '', '', d.hostname + ' con0 is now available', '', '', '', 'Press RETURN to get started.', '');
    s.pending = { type: 'return' };
  }
  function handlePending(s, raw, r) {
    const d = D(s), P = s.pending;
    if (P.type === 'return') {
      if (d.banner) out(r, d.banner, '');
      if (d.lines.con.login && d.lines.con.password) { out(r, 'User Access Verification', ''); s.pending = { type: 'login', tries: 0 }; }
      else { s.pending = null; s.mode = 'user'; }
      return;
    }
    if (P.type === 'login') {
      if (raw === d.lines.con.password) { s.pending = null; s.mode = 'user'; return; }
      P.tries++;
      if (P.tries >= 3) { out(r, '% Bad passwords', '', 'Press RETURN to get started.'); s.pending = { type: 'return' }; }
      return;
    }
    if (P.type === 'enable') {
      const want = d.enableSecret || d.enablePassword;
      if (raw === want) { s.pending = null; s.mode = 'priv'; return; }
      P.tries++;
      if (P.tries >= 3) { out(r, '% Bad secrets', ''); s.pending = null; }
      return;
    }
    if (P.type === 'confirm') { s.pending = null; P.cb(raw, r); }
  }

  /* ===================== 인터페이스 설정 ===================== */
  function setIfs(s, list, range) { s.mode = 'if'; s.ifs = list; s.range = !!range; }
  function resolveIf(d, n, create) {
    if (!n) return null;
    if (d.interfaces[n]) return n;
    if (!create) return null;
    if (/^Loopback\d+$/.test(n) && d.type === 'router') { d.interfaces[n] = Object.assign(rtPort(), { shutdown: false }); return n; }
    if (/^Port-channel\d+$/.test(n)) { d.interfaces[n] = Object.assign(d.type === 'switch' ? swPort() : rtPort(), { shutdown: false }); return n; }
    if (d.type === 'router' && /\.\d+$/.test(n) && d.interfaces[baseOf(n)] && isPhys(baseOf(n))) {
      d.interfaces[n] = Object.assign(rtPort(), { shutdown: false, encap: null }); return n;
    }
    return null;
  }
  function cfgIfCmd(s, a, r) {
    const d = D(s);
    const n = resolveIf(d, parseIf(a[0]), true);
    if (!n) { if (/[,-]\s*\d/.test(a[0].replace(/^port-channel/i, ''))) { cfgIfRange(s, a, r); return; } invalid(r); return; }
    setIfs(s, [n]);
  }
  function cfgIfRange(s, a, r) {
    const d = D(s);
    const list = [];
    for (const part of a[0].split(',')) {
      const p = part.replace(/\s+/g, '');
      if (!p) continue;
      let m = p.match(/^([a-zA-Z-]+)(\d+)\/(\d+)(?:-(\d+))?$/);
      if (m) {
        const base = parseIf(m[1] + m[2] + '/' + m[3]);
        if (!base) { invalid(r); return; }
        const pre = base.replace(/\d+$/, '');
        const from = +m[3], to = m[4] ? +m[4] : from;
        for (let i = from; i <= to; i++) { if (!d.interfaces[pre + i]) { invalid(r); return; } list.push(pre + i); }
        continue;
      }
      const n = resolveIf(d, parseIf(p), true);
      if (!n) { invalid(r); return; }
      list.push(n);
    }
    if (!list.length) { invalid(r); return; }
    setIfs(s, list, true);
  }
  // 포트채널에 한 설정은 멤버에도 적용
  function eachIf(s, fn) {
    const d = D(s);
    const seen = new Set();
    const apply = n => { if (seen.has(n) || !d.interfaces[n]) return; seen.add(n); fn(d.interfaces[n], n, d); };
    s.ifs.forEach(n => {
      apply(n);
      if (isPo(n)) { const g = +n.replace('Port-channel', ''); Object.keys(d.interfaces).filter(k => d.interfaces[k].cg === g).forEach(apply); }
    });
  }
  function setIP(s, a, r) {
    const d = D(s), n = s.ifs[0];
    const [ip, mask] = a;
    if (!isMask(mask)) { out(r, '% Inconsistent address and mask'); return; }
    const bits = maskBits(mask);
    if (bits < 31 && (netOf(ip, mask) === ip || n2ip((andIP(ip, mask) | (~ip2n(mask) >>> 0)) >>> 0) === ip)) {
      out(r, '% Bad mask /' + bits + ' for address ' + ip); return;
    }
    for (const o of Object.keys(d.interfaces)) {
      if (o === n || !d.interfaces[o].ip) continue;
      const x = d.interfaces[o];
      if (inNet(ip, x.ip, x.mask) || inNet(x.ip, ip, mask)) { out(r, '% ' + netOf(ip, mask) + ' overlaps with ' + o); return; }
    }
    const x = d.interfaces[n];
    if (n.includes('.') && x.encap == null) {
      out(r, '', '% Configuring IP routing on a LAN subinterface is only allowed if that', 'subinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,', 'or ISL vLAN.', '');
      return;
    }
    x.ip = ip; x.mask = mask;
  }
  function setIPv6(s, a, r) {
    const m = a[0].match(/^([0-9a-fA-F:]+)\/(\d{1,3})$/);
    if (!m || +m[2] > 128 || !v6norm(m[1])) { invalid(r); return; }
    const addr = v6norm(m[1]), len = +m[2];
    const x = D(s).interfaces[s.ifs[0]];
    x.ipv6 = (x.ipv6 || []).filter(y => y.a === addr || !v6inNet(y.a, addr, Math.min(y.len, len)));
    const ex = x.ipv6.find(y => y.a === addr);
    if (ex) ex.len = len; else x.ipv6.push({ a: addr, len });
  }
  function addStatic(s, a, r) {
    const d = D(s);
    const [net, mask, via, ad] = a;
    if (!isMask(mask) || netOf(net, mask) !== net) { out(r, '%Inconsistent address and mask'); return; }
    const rt = { net, mask, nh: null, ifn: null, ad: ad ? +ad : 1 };
    if (isIP(via)) rt.nh = via;
    else { const n = parseIf(via); if (!n || !d.interfaces[n]) { invalid(r); return; } rt.ifn = n; }
    if (!d.staticRoutes.some(x => x.net === rt.net && x.mask === rt.mask && x.nh === rt.nh && x.ifn === rt.ifn)) d.staticRoutes.push(rt);
  }
  function delStatic(s, a, r) {
    const d = D(s);
    const [net, mask, via] = a;
    const before = d.staticRoutes.length;
    d.staticRoutes = d.staticRoutes.filter(x => !(x.net === net && x.mask === mask && (!via || x.nh === via || x.ifn === parseIf(via))));
    if (before === d.staticRoutes.length) out(r, '%No matching route to delete');
  }
  function areaNorm(a) { return isIP(a) ? String(ip2n(a)) : String(+a); }
  function ensureVlan(d, v, r, kind) {
    if (!d.vlans[v]) { d.vlans[v] = 'VLAN' + String(v).padStart(4, '0'); if (r) out(r, '% ' + (kind || 'Access') + ' VLAN does not exist. Creating vlan ' + v); }
  }
  function channelGroup(s, a, r) {
    const d = D(s);
    const g = +a[0], mode = a[1].toLowerCase();
    const mm = ['active', 'passive', 'on', 'desirable', 'auto'].filter(m => m.startsWith(mode));
    if (g < 1 || g > 255 || mm.length !== 1) { invalid(r); return; }
    const md = mm[0];
    const phys = s.ifs.filter(isPhys);
    if (!phys.length) { invalid(r); return; }
    const existing = Object.keys(d.interfaces).filter(n => d.interfaces[n].cg === g && !phys.includes(n));
    if (existing.length && cgProto(d.interfaces[existing[0]].cgMode) !== cgProto(md)) {
      out(r, 'Command rejected (Port-channel' + g + ', ' + phys[0] + '): Invalid etherchnl mode of the interface'); return;
    }
    const poName = 'Port-channel' + g;
    if (!d.interfaces[poName]) {
      out(r, 'Creating a port-channel interface Port-channel ' + g);
      const po = d.type === 'switch' ? swPort() : rtPort();
      const src = d.interfaces[phys[0]];
      if (d.type === 'switch') ['mode', 'modeSet', 'accessVlan', 'native', 'allowed', 'encapSet'].forEach(k => { po[k] = Array.isArray(src[k]) ? src[k].slice() : src[k]; });
      po.shutdown = false;
      d.interfaces[poName] = po;
    }
    phys.forEach(n => { d.interfaces[n].cg = g; d.interfaces[n].cgMode = md; });
  }
  function noChannelGroup(s) {
    const d = D(s);
    s.ifs.filter(isPhys).forEach(n => { const x = d.interfaces[n]; x.cg = null; x.cgMode = null; });
  }

  function E(p, f) { return { p, f }; }
  function W(fn) { return (s, a, r) => fn(s, r); }

  function execCommands(priv, type) {
    const G = [
      E('ping IP', cmdPing), E('ping WORD', cmdPing), E('ping ipv6 WORD', cmdPing),
      E('traceroute IP', cmdTrace), E('traceroute WORD', cmdTrace),
      E('exit', (s, a, r) => doExitUser(s, r)), E('logout', (s, a, r) => doExitUser(s, r)), E('quit', (s, a, r) => doExitUser(s, r)),
      E('enable', s => {
        const d = D(s);
        if (s.mode === 'priv') return;
        if (d.enableSecret || d.enablePassword) s.pending = { type: 'enable', tries: 0 };
        else s.mode = 'priv';
      }),
      E('show version', W(showVersion)), E('show ip interface brief', W(showIpIntBrief)), E('show history', (s, a, r) => s.hist.slice(-20).forEach(h => out(r, '  ' + h))),
      E('show clock', (s, a, r) => { const t = new Date(); out(r, '*' + t.toTimeString().slice(0, 8) + '.123 KST ' + t.toDateString().slice(4)); }),
      E('show cdp neighbors', W(showCdp)), E('show cdp interface', W(showCdpInt)),
      E('show lldp neighbors', W(showLldpNbr)), E('show lldp interface', W(showLldpInt)),
      E('show interfaces', (s, a, r) => showIntDetail(s, r)), E('show interfaces IF', (s, a, r) => showIntDetail(s, r, a[0])),
    ];
    if (type === 'router') G.push(
      E('show ip route', W(showIpRoute)), E('show ip ospf neighbor', W(showOspfNbr)), E('show ip ospf interface brief', W(showOspfIntBrief)),
      E('show ip ospf interface', (s, a, r) => showOspfInt(s, r)), E('show ip ospf interface IF', (s, a, r) => showOspfInt(s, r, a[0])),
      E('show ip protocols', W(showProtocols)), E('show arp', W(showArp)), E('show ip arp', W(showArp)),
      E('show ipv6 interface brief', W(showIpv6IntBrief)),
    );
    if (type === 'switch') G.push(
      E('show vlan brief', W(showVlanBrief)), E('show vlan', W(showVlanBrief)), E('show interfaces trunk', W(showTrunk)),
      E('show interfaces switchport', (s, a, r) => showSwitchport(s, r)),
      E('show interfaces status', W(showIntStatus)), E('show etherchannel summary', W(showEtherSummary)),
      E('show mac address-table', W(showMac)), E('show mac-address-table', W(showMac)),
    );
    if (priv) {
      G.push(
        E('disable', s => { s.mode = 'user'; }),
        E('configure terminal', (s, a, r) => { out(r, 'Enter configuration commands, one per line.  End with CNTL/Z.'); s.mode = 'config'; }),
        E('show running-config', W(showRun)), E('show startup-config', W(showStart)),
        E('copy running-config startup-config', (s, a, r) => {
          out(r, 'Destination filename [startup-config]? ');
          s.pending = { type: 'confirm', cb: (ans, r2) => { saveCfg(s); out(r2, 'Building configuration...', '[OK]'); } };
        }),
        E('write memory', (s, a, r) => { saveCfg(s); out(r, 'Building configuration...', '[OK]'); }),
        E('write', (s, a, r) => { saveCfg(s); out(r, 'Building configuration...', '[OK]'); }),
        E('erase startup-config', (s, a, r) => {
          out(r, 'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]');
          s.pending = { type: 'confirm', cb: (ans, r2) => { if (/^n/i.test(ans)) return; D(s).startup = null; D(s).startupObj = null; out(r2, '[OK]', 'Erase of nvram: complete'); } };
        }),
        E('reload', (s, a, r) => {
          out(r, 'Proceed with reload? [confirm]');
          s.pending = { type: 'confirm', cb: (ans, r2) => { if (/^n/i.test(ans)) return; doReload(s, r2); } };
        }),
      );
    }
    return G;
  }
  function saveCfg(s) { const d = D(s); const o = clone(d); delete o.startup; delete o.startupObj; d.startupObj = o; d.startup = configBody(d); }
  function doReload(s, r) {
    const d = D(s);
    if (d.startupObj) { const base = clone(d.startupObj); base.startup = d.startup; base.startupObj = d.startupObj; s.S.devices[s.id] = base; }
    out(r, '', 'Booting...', '########################################', '', 'Press RETURN to get started!', '');
    s.mode = 'user'; s.ifs = []; s.pending = { type: 'return' };
  }

  function buildGrammar(mode, type) {
    const R = type === 'router', SW = type === 'switch';
    const toPriv = s => { s.mode = 'priv'; s.ifs = []; };
    const common = [
      E('end', toPriv),
      E('do LINE', (s, a, r) => { const save = s.mode, ifs = s.ifs; s.mode = 'priv'; try { dispatch(s, a[0], r, 'priv', prompt(s).length); } finally { if (s.mode === 'priv') { s.mode = save; s.ifs = ifs; } } }),
    ];
    const lldpCdpIf = [
      E('cdp enable', s => eachIf(s, x => { x.cdp = true; })), E('no cdp enable', s => eachIf(s, x => { x.cdp = false; })),
      E('lldp transmit', s => eachIf(s, x => { x.lldpTx = true; })), E('no lldp transmit', s => eachIf(s, x => { x.lldpTx = false; })),
      E('lldp receive', s => eachIf(s, x => { x.lldpRx = true; })), E('no lldp receive', s => eachIf(s, x => { x.lldpRx = false; })),
    ];
    if (mode === 'user') return execCommands(false, type);
    if (mode === 'priv') return execCommands(true, type);
    if (mode === 'config') {
      const G = common.concat([
        E('exit', toPriv),
        E('hostname WORD', (s, a, r) => {
          if (!/^[A-Za-z][A-Za-z0-9_-]{0,62}$/.test(a[0])) { out(r, '% Hostname contains one or more illegal characters.'); return; }
          D(s).hostname = a[0];
        }),
        E('enable secret LINE', (s, a) => { const t = a[0].split(/\s+/); D(s).enableSecret = t.length > 1 && /^[05]$/.test(t[0]) ? t[1] : t[0]; }),
        E('enable password LINE', (s, a) => { D(s).enablePassword = a[0].split(/\s+/).pop(); }),
        E('no enable secret', s => { D(s).enableSecret = null; }), E('no enable password', s => { D(s).enablePassword = null; }),
        E('service password-encryption', s => { D(s).pwEnc = true; }), E('no service password-encryption', s => { D(s).pwEnc = false; }),
        E('no ip domain-lookup', s => { D(s).domainLookup = false; }), E('ip domain-lookup', s => { D(s).domainLookup = true; }),
        E('no ip domain lookup', s => { D(s).domainLookup = false; }), E('ip domain-name WORD', (s, a) => { D(s).domainName = a[0]; }),
        E('ip domain name WORD', (s, a) => { D(s).domainName = a[0]; }),
        E('banner motd LINE', (s, a, r) => {
          const t = a[0]; const dl = t[0]; const end = t.indexOf(dl, 1);
          if (t.length < 2 || end < 0) { out(r, '% 배너 구분자를 같은 줄에서 닫아 주세요. 예) banner motd #Authorized only#'); return; }
          D(s).banner = t.slice(1, end);
        }),
        E('no banner motd', s => { D(s).banner = null; }),
        E('lldp run', s => { D(s).lldp = true; }), E('no lldp run', s => { D(s).lldp = false; }),
        E('cdp run', s => { D(s).cdp = true; }), E('no cdp run', s => { D(s).cdp = false; }),
        E('interface range LINE', cfgIfRange),
        E('interface IF', cfgIfCmd),
        E('no interface IF', (s, a, r) => {
          const n = parseIf(a[0]), d = D(s);
          if (!n || !d.interfaces[n] || isPhys(n)) { invalid(r); return; }
          delete d.interfaces[n];
          if (isPo(n)) { const g = +n.replace('Port-channel', ''); Object.values(d.interfaces).forEach(x => { if (x.cg === g) { x.cg = null; x.cgMode = null; } }); }
          if (d.ospf) d.ospf.passive = d.ospf.passive.filter(p => p !== n);
        }),
        E('line console NUM', (s, a, r) => { if (a[0] !== '0') { invalid(r); return; } s.mode = 'line'; s.lineType = 'con'; }),
        E('line vty NUM NUM', s => { s.mode = 'line'; s.lineType = 'vty'; }),
        E('line vty NUM', s => { s.mode = 'line'; s.lineType = 'vty'; }),
      ]);
      if (R) G.push(
        E('ip route IP IP WORD', addStatic), E('ip route IP IP WORD NUM', addStatic),
        E('no ip route IP IP WORD', delStatic), E('no ip route IP IP', delStatic),
        E('ipv6 unicast-routing', s => { D(s).ipv6Routing = true; }), E('no ipv6 unicast-routing', s => { D(s).ipv6Routing = false; }),
        E('router ospf NUM', (s, a, r) => {
          const d = D(s), pid = +a[0];
          if (pid < 1 || pid > 65535) { invalid(r); return; }
          if (d.ospf && d.ospf.pid !== pid) { out(r, '% 이 시뮬레이터는 라우터당 OSPF 프로세스 1개만 지원합니다. (현재: ' + d.ospf.pid + ')'); return; }
          if (!d.ospf) d.ospf = { pid, rid: null, networks: [], passive: [] };
          s.mode = 'router';
        }),
        E('no router ospf NUM', (s, a) => {
          const d = D(s);
          if (d.ospf && d.ospf.pid === +a[0]) { d.ospf = null; Object.values(d.interfaces).forEach(x => { if (x.ospfArea && x.ospfArea.pid === +a[0]) delete x.ospfArea; }); }
        }),
      );
      if (SW) G.push(
        E('vlan LINE', (s, a, r) => {
          const vl = parseVlanList(a[0]);
          if (!vl || vl.some(v => v >= 1002 && v <= 1005)) { out(r, '% Invalid VLAN ID'); return; }
          const d = D(s);
          vl.forEach(v => ensureVlan(d, v));
          s.mode = 'vlan'; s.vlan = vl.length === 1 ? vl[0] : null;
        }),
        E('no vlan NUM', (s, a, r) => { const v = +a[0]; if (v === 1) { out(r, '%Default VLAN 1 may not be deleted.'); return; } delete D(s).vlans[v]; }),
      );
      return G;
    }
    if (mode === 'if') {
      const G = common.concat(lldpCdpIf, [
        E('exit', s => { s.mode = 'config'; s.ifs = []; }),
        E('shutdown', s => eachIf(s, x => { x.shutdown = true; })),
        E('no shutdown', s => eachIf(s, x => { x.shutdown = false; })),
        E('description LINE', (s, a) => eachIf(s, x => { x.desc = a[0]; })),
        E('no description', s => eachIf(s, x => { x.desc = ''; })),
        E('interface range LINE', cfgIfRange), E('interface IF', cfgIfCmd),
      ]);
      if (R) G.push(
        E('ip address IP IP', setIP),
        E('no ip address', s => eachIf(s, x => { x.ip = null; x.mask = null; })),
        E('ipv6 address WORD', setIPv6),
        E('no ipv6 address', s => eachIf(s, x => { x.ipv6 = []; })),
        E('no ipv6 address WORD', (s, a) => { const n = v6norm(a[0].split('/')[0]); eachIf(s, x => { x.ipv6 = (x.ipv6 || []).filter(y => y.a !== n); }); }),
        E('ipv6 enable', s => eachIf(s, x => { x.ipv6Enable = true; })), E('no ipv6 enable', s => eachIf(s, x => { x.ipv6Enable = false; })),
        E('encapsulation dot1q NUM', (s, a, r) => {
          const n = s.ifs[0];
          if (!n.includes('.')) { out(r, '% 이 시뮬레이터에서는 서브인터페이스(예: e0/0.10)에서만 설정할 수 있습니다.'); return; }
          D(s).interfaces[n].encap = +a[0];
        }),
        E('ip ospf priority NUM', (s, a, r) => { const p = +a[0]; if (p > 255) { invalid(r); return; } eachIf(s, x => { x.ospfPri = p; }); }),
        E('no ip ospf priority', s => eachIf(s, x => { delete x.ospfPri; })),
        E('ip ospf cost NUM', (s, a) => eachIf(s, x => { x.ospfCost = +a[0]; })),
        E('no ip ospf cost', s => eachIf(s, x => { delete x.ospfCost; })),
        E('ip ospf NUM area WORD', (s, a, r) => {
          const d = D(s), pid = +a[0];
          if (!isIP(a[1]) && !/^\d+$/.test(a[1])) { invalid(r); return; }
          if (d.ospf && d.ospf.pid !== pid) { out(r, '% 이 시뮬레이터는 라우터당 OSPF 프로세스 1개만 지원합니다. (현재: ' + d.ospf.pid + ')'); return; }
          if (!d.ospf) d.ospf = { pid, rid: null, networks: [], passive: [] };
          eachIf(s, x => { x.ospfArea = { pid, area: areaNorm(a[1]) }; });
        }),
        E('no ip ospf NUM area WORD', s => eachIf(s, x => { delete x.ospfArea; })),
        ...['auto', 'full', 'half'].map(m => E('duplex ' + m, () => {})), ...['10', '100', '1000', 'auto'].map(m => E('speed ' + m, () => {})),
      );
      if (SW) G.push(
        E('switchport', () => {}),
        E('switchport trunk encapsulation dot1q', s => eachIf(s, x => { x.encapSet = true; })),
        E('switchport trunk encapsulation negotiate', s => eachIf(s, x => { x.encapSet = false; })),
        E('switchport mode access', s => eachIf(s, x => { x.mode = 'access'; x.modeSet = true; })),
        E('switchport mode trunk', (s, a, r) => {
          const d = D(s);
          let rejected = false;
          eachIf(s, x => {
            if (d.needEncap && !x.encapSet) { if (!rejected) out(r, 'Command rejected: An interface whose trunk encapsulation is "Auto" can not be configured to "trunk" mode.'); rejected = true; return; }
            x.mode = 'trunk'; x.modeSet = true;
          });
        }),
        ...['auto', 'desirable'].map(m => E('switchport mode dynamic ' + m, s => eachIf(s, x => { x.mode = 'access'; x.modeSet = false; }))),
        E('no switchport mode', s => eachIf(s, x => { x.mode = 'access'; x.modeSet = false; })),
        E('switchport access vlan NUM', (s, a, r) => {
          const v = +a[0], d = D(s);
          if (v < 1 || v > 4094) { invalid(r); return; }
          ensureVlan(d, v, r, 'Access');
          eachIf(s, x => { x.accessVlan = v; });
        }),
        E('no switchport access vlan', s => eachIf(s, x => { x.accessVlan = 1; })),
        E('switchport voice vlan NUM', (s, a, r) => {
          const v = +a[0], d = D(s);
          if (v < 1 || v > 4094) { invalid(r); return; }
          ensureVlan(d, v, r, 'Voice');
          eachIf(s, x => { x.voice = v; });
        }),
        E('no switchport voice vlan', s => eachIf(s, x => { x.voice = null; })),
        E('switchport trunk native vlan NUM', (s, a) => eachIf(s, x => { x.native = +a[0]; })),
        E('no switchport trunk native vlan', s => eachIf(s, x => { x.native = 1; })),
        E('switchport trunk allowed vlan LINE', (s, a, r) => {
          const t = a[0].trim().split(/\s+/);
          let op = 'set', list = t[0];
          if (['add', 'remove', 'except'].includes(t[0])) { op = t[0]; list = t[1]; }
          if (t[0] === 'all') { eachIf(s, x => { x.allowed = null; }); return; }
          if (t[0] === 'none') { eachIf(s, x => { x.allowed = []; }); return; }
          const vl = list && parseVlanList(list);
          if (!vl) { invalid(r); return; }
          const ALL = () => Array.from({ length: 4094 }, (_, i) => i + 1);
          eachIf(s, x => {
            if (op === 'set') x.allowed = vl.slice();
            else if (op === 'add') x.allowed = x.allowed ? [...new Set(x.allowed.concat(vl))].sort((p, q) => p - q) : null;
            else if (op === 'remove') x.allowed = (x.allowed || ALL()).filter(v => !vl.includes(v));
            else x.allowed = ALL().filter(v => !vl.includes(v));
            if (x.allowed && x.allowed.length >= 4094) x.allowed = null;
          });
        }),
        E('no switchport trunk allowed vlan', s => eachIf(s, x => { x.allowed = null; })),
        E('switchport nonegotiate', () => {}),
        ...['active', 'auto', 'desirable', 'on', 'passive'].map(m => E('channel-group NUM mode ' + m, (s, a, r) => channelGroup(s, [a[0], m], r))),
        E('no channel-group', noChannelGroup),
        ...['lacp', 'pagp'].map(m => E('channel-protocol ' + m, () => {})),
        E('spanning-tree portfast', (s, a, r) => { eachIf(s, x => { x.portfast = true; }); out(r, '%Warning: portfast should only be enabled on ports connected to a single host.'); }),
        E('no spanning-tree portfast', s => eachIf(s, x => { x.portfast = false; })),
      );
      return G;
    }
    if (mode === 'router') {
      const o = s => D(s).ospf;
      return common.concat([
        E('exit', s => { s.mode = 'config'; }),
        E('network IP IP area WORD', (s, a, r) => {
          const [ip, wild, area] = a;
          if (!isIP(area) && !/^\d+$/.test(area)) { invalid(r); return; }
          if (!o(s).networks.some(x => x.ip === ip && x.wild === wild)) o(s).networks.push({ ip, wild, area: areaNorm(area) });
          else out(r, '% 이미 같은 network 문이 있습니다.');
        }),
        E('no network IP IP area WORD', (s, a) => { o(s).networks = o(s).networks.filter(x => !(x.ip === a[0] && x.wild === a[1])); }),
        E('router-id IP', (s, a, r) => { o(s).rid = a[0]; out(r, '% OSPF: Reload or use "clear ip ospf process" command, for this to take effect'); }),
        E('no router-id', s => { o(s).rid = null; }),
        E('passive-interface IF', (s, a, r) => {
          const n = parseIf(a[0]);
          if (!n || !D(s).interfaces[n]) { invalid(r); return; }
          if (!o(s).passive.includes(n)) o(s).passive.push(n);
        }),
        E('no passive-interface IF', (s, a) => { const n = parseIf(a[0]); o(s).passive = o(s).passive.filter(x => x !== n); }),
        E('auto-cost reference-bandwidth NUM', () => {}),
      ]);
    }
    if (mode === 'line') {
      const L = s => D(s).lines[s.lineType];
      return common.concat([
        E('exit', s => { s.mode = 'config'; }),
        E('password LINE', (s, a) => { L(s).password = a[0].split(/\s+/).pop(); }),
        E('no password', s => { L(s).password = null; }),
        E('login', (s, a, r) => { L(s).login = true; if (!L(s).password) out(r, '% Login disabled on line, until \'password\' is set'); }),
        E('no login', s => { L(s).login = false; }),
        E('logging synchronous', s => { L(s).sync = true; }),
        E('exec-timeout NUM NUM', () => {}), E('exec-timeout NUM', () => {}),
        E('transport input LINE', (s, a) => { L(s).transport = a[0]; }),
      ]);
    }
    if (mode === 'vlan') {
      return common.concat([
        E('exit', s => { s.mode = 'config'; }),
        E('name WORD', (s, a, r) => { if (s.vlan == null) { out(r, '% 여러 VLAN을 한 번에 만들 때는 이름을 지정할 수 없습니다.'); return; } D(s).vlans[s.vlan] = a[0].slice(0, 32); }),
        E('no name', s => { if (s.vlan != null) D(s).vlans[s.vlan] = 'VLAN' + String(s.vlan).padStart(4, '0'); }),
      ]);
    }
    return [];
  }

  /* ===================== 디스패치 ===================== */
  const SUBMODES = ['if', 'router', 'line', 'vlan'];
  function dispatch(s, line, r, mode, promptLen) {
    const d = D(s);
    const toks = tokenize(line);
    if (!toks.length) return;
    const words = toks.map(x => x.t);
    const m = matchCore(grammar(mode, d.type), words);
    if (m.ok) { m.entry.f(s, m.args, r, line); return; }
    if (SUBMODES.includes(mode) && m.err !== 'ambiguous') {
      const m2 = matchCore(grammar('config', d.type), words);
      if (m2.ok) { s.mode = 'config'; s.ifs = []; m2.entry.f(s, m2.args, r, line); return; }
    }
    if (m.err === 'ambiguous') { out(r, '% Ambiguous command:  "' + line.trim() + '"'); return; }
    if (m.err === 'incomplete') { out(r, '% Incomplete command.', ''); return; }
    if ((mode === 'user' || mode === 'priv') && words.length === 1 && m.pos === 0) {
      out(r, 'Translating "' + words[0] + '"' + (d.domainLookup ? '...domain server (255.255.255.255)' : ''), '% Unknown command or computer name, or unable to find computer address');
      return;
    }
    const col = promptLen + (toks[m.pos] ? toks[m.pos].i : line.length);
    out(r, ' '.repeat(col) + '^', "% Invalid input detected at '^' marker.", '');
  }

  /* ===================== PC / 전화기 명령 ===================== */
  function runPC(s, line, r) {
    const S = s.S, d = D(s);
    const t = line.split(/\s+/);
    const cmd = t[0].toLowerCase();
    if (cmd === 'help' || cmd === '?') {
      out(r, '사용 가능한 명령:', '  ipconfig                               IP 설정 보기',
        '  ipconfig <IP> <마스크> [게이트웨이]     IP 설정 (예: ipconfig 10.2.2.10 255.255.255.0 10.2.2.1)',
        '  ip <IP>/<프리픽스> [게이트웨이]          간단 설정 (예: ip 10.2.2.10/24 10.2.2.1)',
        '  ping <IP>                              연결 확인', '  tracert <IP>                           경로 추적', '  cls                                    화면 지우기', '');
      return;
    }
    if (cmd === 'cls' || cmd === 'clear') { r.clear = true; return; }
    if (cmd === 'ipconfig') {
      if (t.length === 1 || t[1] === '/all') {
        out(r, '', (d.type === 'phone' ? 'Voice' : 'FastEthernet0') + ' Connection:(default port)', '', '   Link-local IPv6 Address.........: ' + linkLocal(s.id, 'NIC').toUpperCase(),
          '   IPv4 Address....................: ' + (d.ip || '0.0.0.0'), '   Subnet Mask.....................: ' + (d.mask || '0.0.0.0'),
          '   Default Gateway.................: ' + (d.gw || '0.0.0.0'), '');
        return;
      }
      return setPCip(s, t[1], t[2], t[3], r);
    }
    if (cmd === 'ip') {
      const m = (t[1] || '').match(/^(.+)\/(\d+)$/);
      if (m) return setPCip(s, m[1], len2mask(+m[2]), t[2], r);
      return setPCip(s, t[1], t[2], t[3], r);
    }
    if (cmd === 'ping') {
      const dst = t[t.length - 1];
      if (!isIP(dst)) { out(r, 'Ping request could not find host ' + (dst || '') + '. Please check the name and try again.'); return; }
      if (!d.ip) { out(r, 'IP 주소가 설정되어 있지 않습니다. (ipconfig 로 설정하세요)'); return; }
      const p = simPing(S, s.id, dst);
      out(r, '', 'Pinging ' + dst + ' with 32 bytes of data:', '');
      let recv = 0;
      const lostFirst = p.ok && !p.local && arpLearn(s.id, p);
      const ttl = p.ok ? (isRouterIP(S, dst) ? 255 : 128) - Math.max(0, (p.hops || 0) - 1) : 0;
      for (let i = 0; i < 4; i++) {
        let l2;
        if (p.ok && !(lostFirst && i === 0)) { l2 = 'Reply from ' + dst + ': bytes=32 time' + (i ? '<1ms' : '=1ms') + ' TTL=' + ttl; recv++; }
        else if (!p.ok && p.reason === 'unreach' && p.unreachFrom) l2 = 'Reply from ' + p.unreachFrom + ': Destination host unreachable.';
        else l2 = 'Request timed out.';
        r.stream.push({ t: l2 + '\n', d: l2.startsWith('Reply') ? 350 : 900 });
      }
      r.stream.push({ t: '\nPing statistics for ' + dst + ':\n    Packets: Sent = 4, Received = ' + recv + ', Lost = ' + (4 - recv) + ' (' + ((4 - recv) * 25) + '% loss),\n' + (recv ? 'Approximate round trip times in milli-seconds:\n    Minimum = 0ms, Maximum = 1ms, Average = 0ms\n' : ''), d: 80 });
      pushAnim(r, p);
      return;
    }
    if (cmd === 'tracert' || cmd === 'traceroute') {
      const dst = t[1];
      if (!isIP(dst)) { out(r, 'Unable to resolve target system name ' + (dst || '') + '.'); return; }
      const f = deliver(S, s.id, dst);
      out(r, '', 'Tracing route to ' + dst + ' over a maximum of 30 hops: ', '');
      f.hopIPs.forEach((ip, i) => r.stream.push({ t: padL(i + 1, 3) + '   0 ms      0 ms      ' + (i ? '1' : '0') + ' ms      ' + ip + '\n', d: 300 }));
      if (!f.ok) { for (let i = 1; i <= 3; i++) r.stream.push({ t: padL(f.hopIPs.length + i, 3) + '   *         *         *         Request timed out.\n', d: 700 }); r.stream.push({ t: '(이후 응답 없음 - 추적을 중단합니다)\n', d: 50 }); }
      else r.stream.push({ t: '\nTrace complete.\n', d: 50 });
      pushAnim(r, simPing(S, s.id, dst));
      return;
    }
    out(r, 'Invalid Command.');
  }
  function isRouterIP(S, ip) { return Object.keys(S.devices).some(id => S.devices[id].type === 'router' && l3Ifs(S, id).some(x => x.ip === ip)); }
  function setPCip(s, ip, mask, gw, r) {
    const d = D(s);
    if (!isIP(ip) || !isMask(mask) || (gw && !isIP(gw))) { out(r, '잘못된 형식입니다. 예) ipconfig 10.2.2.10 255.255.255.0 10.2.2.1'); return; }
    d.ip = ip; d.mask = mask; d.gw = gw || null;
    out(r, 'IP 설정 완료: ' + ip + ' / ' + mask + (gw ? '  게이트웨이 ' + gw : ''));
  }

  /* ===================== 로그(링크/OSPF/채널 상태 변화) ===================== */
  function snapshot(S) {
    const ifs = {}, nb = {}, cg = {};
    for (const id of Object.keys(S.devices)) {
      const d = S.devices[id];
      if (hostLike(d)) continue;
      for (const n of Object.keys(d.interfaces)) {
        if (n.includes('.')) continue;
        const st = ifStatus(S, id, n); ifs[id + '|' + n] = st.status + '|' + st.proto;
        const ms = memberState(S, id, n);
        if (ms) cg[id + '|' + n] = ms;
      }
      if (d.type === 'router' && d.ospf) nb[id] = ospfNeighbors(S, id).map(x => x.rid + '|' + x.ifn);
    }
    return { ifs, nb, cg };
  }
  function diffLogs(S, A, B, r) {
    const add = (id, line) => { (r.logs[id] = r.logs[id] || []).push(line); };
    for (const k of Object.keys(B.ifs)) {
      const [id, n] = k.split('|');
      const was = (A.ifs[k] || 'none|none').split('|'), now = B.ifs[k].split('|');
      if (!A.ifs[k] && !n.startsWith('Loopback') && !isPo(n)) continue;
      if (was[0] !== now[0]) add(id, '%LINK-' + (now[0] === 'up' ? '3-UPDOWN' : '5-CHANGED') + ': Interface ' + n + ', changed state to ' + now[0]);
      if (was[1] !== now[1]) add(id, '%LINEPROTO-5-UPDOWN: Line protocol on Interface ' + n + ', changed state to ' + now[1]);
    }
    for (const k of Object.keys(B.cg)) {
      const [id, n] = k.split('|');
      if (A.cg[k] !== B.cg[k] && B.cg[k] === 's') add(id, '%EC-5-CANNOT_BUNDLE2: ' + shortIf(n) + ' is not compatible with its partner and will be suspended');
    }
    const ids = new Set(Object.keys(A.nb).concat(Object.keys(B.nb)));
    for (const id of ids) {
      const d = S.devices[id];
      const pid = d.ospf ? d.ospf.pid : 1;
      const a = A.nb[id] || [], b = B.nb[id] || [];
      b.filter(x => !a.includes(x)).forEach(x => { const [rid, ifn] = x.split('|'); add(id, '%OSPF-5-ADJCHG: Process ' + pid + ', Nbr ' + rid + ' on ' + ifn + ' from LOADING to FULL, Loading Done'); });
      a.filter(x => !b.includes(x)).forEach(x => { const [rid, ifn] = x.split('|'); add(id, '%OSPF-5-ADJCHG: Process ' + pid + ', Nbr ' + rid + ' on ' + ifn + ' from FULL to DOWN, Neighbor Down: Interface down or detached'); });
    }
  }

  /* ===================== 공개 API ===================== */
  function exec(s, raw) {
    const r = res();
    const S = s.S;
    const before = snapshot(S);
    const p = prompt(s);
    try {
      if (s.pending) handlePending(s, raw, r);
      else {
        const d = D(s);
        const line = raw.replace(/\s+$/, '');
        if (line.trim()) {
          s.hist.push(line.trim());
          if (hostLike(d)) runPC(s, line.trim(), r);
          else if (!line.trim().startsWith('!')) dispatch(s, line, r, s.mode, p.length);
        }
      }
    } catch (e) {
      out(r, '% 내부 오류: ' + e.message);
      if (typeof console !== 'undefined') console.error(e);
    }
    r.masked = isMasked(s);
    diffLogs(S, before, snapshot(S), r);
    return r;
  }
  function optionsAt(s, words) {
    const d = D(s);
    const G = grammar(s.mode, d.type);
    let live = G.map(e => ({ pat: e.p.split(' ') }));
    for (let i = 0; i < words.length; i++) {
      const tl = words[i].toLowerCase();
      const kw = live.filter(c => i < c.pat.length && !isParam(c.pat[i]) && c.pat[i].startsWith(tl));
      const exact = kw.filter(c => c.pat[i] === tl);
      if (exact.length) live = exact;
      else if (kw.length) { if (new Set(kw.map(c => c.pat[i])).size > 1) return []; live = kw; }
      else live = live.filter(c => i < c.pat.length && isParam(c.pat[i]) && paramOK(c.pat[i], words[i]));
      if (live.some(c => c.pat[i] === 'LINE' || c.pat[i] === 'IF')) return live.filter(c => c.pat[i] === 'LINE' || c.pat[i] === 'IF').map(c => ({ pat: c.pat.slice(0, i + 1), rest: true }));
    }
    return live;
  }
  function help(s, text) {
    const d = D(s);
    if (s.pending) return [];
    if (hostLike(d)) return ['help 를 입력하면 명령 목록을 볼 수 있습니다.'];
    const toks = tokenize(text).map(x => x.t);
    const lines = [];
    if (text === '' || /\s$/.test(text)) {
      const live = optionsAt(s, toks);
      const seen = new Set();
      for (const c of live) {
        if (c.rest) { if (!seen.has('<cr>')) { seen.add('<cr>'); lines.push('  <cr>'); } continue; }
        const p = c.pat[toks.length];
        const key = p === undefined ? '<cr>' : p;
        if (seen.has(key)) continue;
        seen.add(key);
        if (p === undefined) lines.push('  <cr>');
        else if (isParam(p)) lines.push('  ' + pad(PARAM_HELP[p], 18) + (p === 'IP' ? 'IP address / mask' : p === 'NUM' ? 'Number' : ''));
        else lines.push('  ' + pad(p, 18) + (HELP_CTX[c.pat[toks.length - 1] + ' ' + p] || HELP[p] || ''));
      }
      if (!lines.length) return ['% Unrecognized command'];
      return lines.sort((a, b) => (a.trim() === '<cr>') - (b.trim() === '<cr>') || a.localeCompare(b));
    }
    const part = toks.pop().toLowerCase();
    const live = optionsAt(s, toks);
    const words = new Set();
    for (const c of live) { const p = c.pat[toks.length]; if (p && !isParam(p) && p.startsWith(part)) words.add(p); }
    if (!words.size) return ['% Unrecognized command'];
    return [[...words].sort().join('  ')];
  }
  function complete(s, text) {
    const d = D(s);
    if (s.pending || hostLike(d) || /\s$/.test(text) || !text.trim()) return text;
    const toks = tokenize(text);
    const words = toks.map(x => x.t);
    const part = words.pop().toLowerCase();
    const live = optionsAt(s, words);
    const opts = new Set();
    for (const c of live) { const p = c.pat[words.length]; if (p && !isParam(p) && p.startsWith(part)) opts.add(p); }
    if (opts.size !== 1) return text;
    const last = toks[toks.length - 1];
    return text.slice(0, last.i) + [...opts][0] + ' ';
  }

  const API = {
    emptyState, newRouter, newSwitch, newPC, newPhone, clone, eth,
    newSession, exec, prompt, boot, help, complete, isMasked,
    ifStatus, linkUp, linkOf, simPing, simPing6, canPing, routeTable, ospfNeighbors, ospfIfs, routerId, ospfRole, isDR, ospfPri, configBody, saved,
    memberState, poStatus, lldpNeighbors, cdpNeighbors, segment,
    isIP, isMask, len2mask, maskBits, shortIf, lowIf, parseIf, netOf, v6norm, fmtVlanList,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.CCNA = API;
})(typeof window !== 'undefined' ? window : globalThis);
