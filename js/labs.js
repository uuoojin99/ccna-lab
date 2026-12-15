/* CCNA Lab Simulator - LAB 22문제 (CCNA 200-301 모의고사 LAB 기반)
 * 문제(tasks)는 영어, 해설(explain)은 한국어입니다.
 */
(function (root) {
  'use strict';
  const C = root.CCNA || (typeof require !== 'undefined' ? require('./engine.js') : null);

  /* ---------- 토폴로지 구성 도우미 ---------- */
  const P = s => s === 'NIC' || s === 'SW' || s === 'PC' ? s : C.parseIf(s);
  function build(nodes, links) {
    const S = C.emptyState();
    for (const [id, type, x, y, extra] of nodes) {
      S.topo.nodes[id] = { x, y };
      S.devices[id] = type === 'R' ? C.newRouter(id) : type === 'S' ? C.newSwitch(id) : type === 'H' ? C.newPhone(id) : C.newPC(id);
      if (extra) Object.assign(S.devices[id], extra);
    }
    S.topo.links = links.map(([a, pa, b, pb], i) => ({ id: 'L' + (i + 1), a: [a, P(pa)], b: [b, P(pb)] }));
    return S;
  }
  const dev = (S, id) => S.devices[id];
  const ifx = (S, id, p) => dev(S, id).interfaces[P(p)] || {};
  const tmpl = (S, id) => Object.assign(C.clone(dev(S, id).interfaces['Ethernet0/0']), { ip: null, mask: null, ipv6: [], desc: '' });
  function rip(S, id, p, ip, mask) { const x = dev(S, id).interfaces[P(p)] || (dev(S, id).interfaces[P(p)] = tmpl(S, id)); x.ip = ip; x.mask = mask; x.shutdown = false; return x; }
  function sub(S, id, p, tag, ip, mask) { const n = P(p) + '.' + tag; dev(S, id).interfaces[n] = Object.assign(tmpl(S, id), { ip, mask, shutdown: false, encap: tag }); ifx(S, id, p).shutdown = false; }
  function up(S, id, ...ps) { ps.forEach(p => { ifx(S, id, p).shutdown = false; }); }
  function trunk(S, id, ...ps) { ps.forEach(p => Object.assign(ifx(S, id, p), { mode: 'trunk', modeSet: true, encapSet: true })); }
  function access(S, id, p, v) { Object.assign(ifx(S, id, p), { mode: 'access', modeSet: true, accessVlan: v }); }
  function vlans(S, id, map) { Object.assign(dev(S, id).vlans, map); }
  function pc(S, id, ip, mask, gw) { Object.assign(dev(S, id), { ip, mask, gw: gw || null }); }
  function ospf(S, id, pid, nets, rid) { dev(S, id).ospf = { pid, rid: rid || null, networks: nets.map(([ip, wild, area]) => ({ ip, wild, area: String(area) })), passive: [] }; }

  /* ---------- 채점 도우미 ---------- */
  const sameList = (a, b) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
  const allowedIs = (x, list) => list === null ? x.allowed == null : sameList(x.allowed, list);
  const isTrunk = x => x.mode === 'trunk';
  const isAccess = (x, v) => x.mode === 'access' && x.modeSet && x.accessVlan === v;
  const hasVoice = (x, v) => x.voice === v;
  const vlanNamed = (S, id, v, name) => dev(S, id).vlans[v] === name;
  const ports = list => list.map(P);
  function bundled(S, id, ps, g, mode) {
    return ports(ps).every(p => { const x = dev(S, id).interfaces[p]; return x.cg === g && x.cgMode === mode; });
  }
  function bundleUp(S, id, ps) { return ports(ps).every(p => C.memberState(S, id, p) === 'P'); }
  const lldpPair = (S, a, b) => dev(S, a).lldp && dev(S, b).lldp && C.lldpNeighbors(S, a).some(n => n.dev === b) && C.lldpNeighbors(S, b).some(n => n.dev === a);
  const hasIP = (S, id, p, ip, mask) => { const x = ifx(S, id, p); return x.ip === ip && x.mask === mask; };
  const hasV6 = (S, id, p, a, len) => (ifx(S, id, p).ipv6 || []).some(y => y.a === C.v6norm(a) && y.len === len);
  const hasNet = (S, id, ip, wild, area) => !!dev(S, id).ospf && dev(S, id).ospf.networks.some(n => n.ip === ip && n.wild === wild && n.area === String(area));
  const nbrs = (S, id, ...others) => others.every(o => C.ospfNeighbors(S, id).some(n => n.dev === o));
  const drOn = (S, id, ...ps) => ports(ps).every(p => C.ospfPri(S, id, p) > 1 && C.isDR(S, id, p));

  /* ---------- 공통 랩 생성기 ---------- */
  // IPv4 / IPv6 주소 랩
  function addrLab(o) {
    const p = o.port;
    return {
      title: 'IPv4 / IPv6 Addressing', topic: 'Addressing',
      intro: 'Configure addressing between the two routers by completing the following tasks.',
      table: [['IPv4', o.v4net], ['IPv6', o.v6net]],
      setup: () => {
        const S = build([['R1', 'R', 230, 210], ['R2', 'R', 590, 210]], [['R1', p, 'R2', p]]);
        up(S, 'R1', p); up(S, 'R2', p);
        return S;
      },
      tasks: [
        { t: `Task 1: Configure R1 ${p} with the first usable host IPv4 address in ${o.v4net}.`, c: S => hasIP(S, 'R1', p, o.r1, o.mask) },
        { t: `Task 1: Configure R2 ${p} with the last usable host IPv4 address in ${o.v4net}.`, c: S => hasIP(S, 'R2', p, o.r2, o.mask) },
        { t: `Task 2: Configure R1 ${p} with the first usable host IPv6 address in ${o.v6net}.`, c: S => hasV6(S, 'R1', p, o.r1v6, o.len) },
        { t: `Task 2: Configure R2 ${p} with the last usable host IPv6 address in ${o.v6net}.`, c: S => hasV6(S, 'R2', p, o.r2v6, o.len) },
        { t: 'Verify: R1 can ping R2 over IPv4 and IPv6.', c: S => C.canPing(S, 'R1', o.r2) && C.canPing(S, 'R1', o.r2v6) },
      ],
      solution: {
        R1: ['enable', 'configure terminal', 'interface ' + p, `ip address ${o.r1} ${o.mask}`, 'ipv6 enable', `ipv6 address ${o.r1v6}/${o.len}`, 'no shutdown', 'end', 'write memory'],
        R2: ['enable', 'configure terminal', 'interface ' + p, `ip address ${o.r2} ${o.mask}`, 'ipv6 enable', `ipv6 address ${o.r2v6}/${o.len}`, 'no shutdown', 'end', 'write memory'],
      },
      verify: 'show ip interface brief / show ipv6 interface brief / ping',
      explain: o.explain,
    };
  }
  // 음성/데이터 VLAN + LLDP 랩 (Sw1 - Sw2)
  function voiceLab(o) {
    return {
      title: o.title, topic: 'VLAN · LLDP',
      intro: 'Complete the tasks below.',
      table: o.table,
      tableHead: ['VLAN Type', 'VLAN', 'VLAN Name', 'SW1', 'SW2'],
      setup: () => build([['Sw1', 'S', 230, 200], ['Sw2', 'S', 590, 200]], [['Sw1', 'e0/0', 'Sw2', 'e0/0']]),
      tasks: o.tasks,
      solution: o.solution,
      verify: o.verify || 'show vlan brief / show interfaces switchport / show lldp neighbors',
      explain: o.explain,
    };
  }
  function ospfTriangle(o) {
    const S = build([['R1', 'R', 410, 60], ['R3', 'R', 170, 340], ['R2', 'R', 650, 340]],
      [['R1', 'e0/0', 'R2', 'e0/0'], ['R1', 'e0/1', 'R3', 'e0/0'], ['R3', 'e0/1', 'R2', 'e0/1']]);
    const [n12, n13, n23] = o.nets;
    rip(S, 'R1', 'e0/0', n12.r1, n12.mask); rip(S, 'R2', 'e0/0', n12.r2, n12.mask);
    rip(S, 'R1', 'e0/1', n13.r1, n13.mask); rip(S, 'R3', 'e0/0', n13.r3, n13.mask);
    rip(S, 'R3', 'e0/1', n23.r3, n23.mask); rip(S, 'R2', 'e0/1', n23.r2, n23.mask);
    rip(S, 'R1', 'lo0', o.lo.R1, '255.255.255.255'); rip(S, 'R2', 'lo0', o.lo.R2, '255.255.255.255'); rip(S, 'R3', 'lo0', o.lo.R3, '255.255.255.255');
    return S;
  }

  /* =================================================================== */
  const LABS = [
    /* ---------------- LAB 1 ---------------- */
    {
      title: 'Trunk · LACP', topic: 'Trunking · EtherChannel',
      intro: 'All relevant ports are pre-configured as 802.1q trunks. Complete the tasks below.',
      setup: () => {
        const S = build([['R1', 'R', 200, 45], ['SW-1', 'S', 200, 195], ['SW-2', 'S', 600, 195], ['SW-3', 'S', 200, 365], ['SW-4', 'S', 600, 365]],
          [['R1', 'e0/0', 'SW-1', 'e0/0'], ['SW-1', 'e0/1', 'SW-2', 'e0/1'], ['SW-1', 'e0/2', 'SW-3', 'e0/2'], ['SW-2', 'e0/2', 'SW-4', 'e0/2'], ['SW-3', 'e0/0', 'SW-4', 'e0/0'], ['SW-3', 'e0/1', 'SW-4', 'e0/1']]);
        up(S, 'R1', 'e0/0');
        trunk(S, 'SW-1', 'e0/0', 'e0/1', 'e0/2'); trunk(S, 'SW-2', 'e0/1', 'e0/2');
        trunk(S, 'SW-3', 'e0/0', 'e0/1', 'e0/2'); trunk(S, 'SW-4', 'e0/0', 'e0/1', 'e0/2');
        ['SW-1', 'SW-2', 'SW-3', 'SW-4'].forEach(id => vlans(S, id, { 5: 'VLAN0005', 6: 'VLAN0006' }));
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure SW-1 port E0/0 to only permit VLANs 5 and 6.', c: S => allowedIs(ifx(S, 'SW-1', 'e0/0'), [5, 6]) },
        { t: 'Task 2: Configure SW-1 port E0/1 to use VLAN 77 as the native VLAN.', c: S => ifx(S, 'SW-1', 'e0/1').native === 77 },
        { t: 'Task 2: Configure SW-2 port E0/1 to use VLAN 77 as the native VLAN.', c: S => ifx(S, 'SW-2', 'e0/1').native === 77 },
        { t: 'Task 3: Configure SW-2 port E0/2 to only permit VLAN 6.', c: S => allowedIs(ifx(S, 'SW-2', 'e0/2'), [6]) },
        { t: 'Task 4: Using LACP, bundle SW-3 E0/0 and E0/1 into Port-channel 34 (SW-3 must negotiate).', c: S => bundled(S, 'SW-3', ['e0/0', 'e0/1'], 34, 'active') },
        { t: 'Task 4: Bundle SW-4 E0/0 and E0/1 into Port-channel 34 (SW-4 must NOT initiate negotiation).', c: S => bundled(S, 'SW-4', ['e0/0', 'e0/1'], 34, 'passive') },
        { t: 'Verify: Po34 is up (SU) with both members bundled (P) and the trunks are intact.', c: S => bundleUp(S, 'SW-3', ['e0/0', 'e0/1']) && ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, 'SW-3', p)) && isTrunk(ifx(S, 'SW-4', p))) },
      ],
      solution: {
        'SW-1': ['enable', 'configure terminal', 'interface e0/0', 'switchport trunk allowed vlan 5,6', 'interface e0/1', 'switchport trunk native vlan 77', 'end', 'write memory'],
        'SW-2': ['enable', 'configure terminal', 'interface e0/1', 'switchport trunk native vlan 77', 'interface e0/2', 'switchport trunk allowed vlan 6', 'end', 'write memory'],
        'SW-3': ['enable', 'configure terminal', 'interface range e0/0-1', 'channel-group 34 mode active', 'end', 'write memory'],
        'SW-4': ['enable', 'configure terminal', 'interface range e0/0-1', 'channel-group 34 mode passive', 'end', 'write memory'],
      },
      verify: 'show interfaces trunk / show etherchannel summary',
      explain: [
        '**허용 VLAN 제한**: `switchport trunk allowed vlan 5,6` 은 기존 목록을 **덮어씁니다**. 기존 목록에 추가하려면 `allowed vlan add` 를 써야 합니다. SW-1 E0/0은 5,6만, SW-2 E0/2는 6만 남깁니다.',
        '**Native VLAN**: 트렁크에서 태그 없이 전달되는 VLAN입니다. 링크 양끝(SW-1 E0/1, SW-2 E0/1)이 같아야 하며 다르면 CDP가 native VLAN mismatch 경고를 냅니다.',
        '**LACP 모드**: "Only SW-3 must negotiate" 는 SW-3만 LACP 협상을 먼저 시작한다는 뜻이므로 SW-3 = `active`, SW-4 = `passive` 입니다. active-passive, active-active는 채널이 형성되지만 passive-passive는 형성되지 않습니다.',
        '"트렁크 설정을 그대로 유지"하라는 조건이 있으므로 멤버 포트의 trunk 설정은 건드리지 않고 `channel-group` 만 추가합니다. 채널 멤버들은 trunk/allowed/native 설정이 서로 같아야 묶입니다.',
        '확인: `show etherchannel summary` 에서 Po34(SU), Et0/0(P) Et0/1(P), `show interfaces trunk` 에서 허용 VLAN과 native VLAN을 봅니다.',
      ],
    },
    /* ---------------- LAB 2 ---------------- */
    {
      title: 'OSPF · DR', topic: 'OSPF',
      intro: 'Configure OSPF routing for the network by completing the following tasks. R1 and R3 are already running OSPF in area 0.',
      table: [['R1 Lo0', '10.1.1.1/32'], ['R2 Lo0', '10.2.2.2/32'], ['R3 Lo0', '10.3.3.3/32'], ['R1–R2', '10.0.12.0/30'], ['R1–R3', '10.0.13.0/29'], ['R2–R3', '10.0.23.0/28']],
      setup: () => {
        const S = ospfTriangle({ nets: [{ r1: '10.0.12.1', r2: '10.0.12.2', mask: '255.255.255.252' }, { r1: '10.0.13.1', r3: '10.0.13.3', mask: '255.255.255.248' }, { r3: '10.0.23.3', r2: '10.0.23.2', mask: '255.255.255.240' }], lo: { R1: '10.1.1.1', R2: '10.2.2.2', R3: '10.3.3.3' } });
        ospf(S, 'R1', 1, [['10.0.12.0', '0.0.0.3', 0], ['10.0.13.0', '0.0.0.7', 0], ['10.1.1.1', '0.0.0.0', 0]]);
        ospf(S, 'R3', 1, [['10.0.13.0', '0.0.0.7', 0], ['10.0.23.0', '0.0.0.15', 0], ['10.3.3.3', '0.0.0.0', 0]]);
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure OSPF on R2 using process ID 30.', c: S => !!dev(S, 'R2').ospf && dev(S, 'R2').ospf.pid === 30 },
        { t: 'Task 1: Use 10.22.22.22 as the router ID.', c: S => dev(S, 'R2').ospf && dev(S, 'R2').ospf.rid === '10.22.22.22' },
        { t: 'Task 1: Under the OSPF process, advertise exactly 10.0.23.0/28.', c: S => hasNet(S, 'R2', '10.0.23.0', '0.0.0.15', 0) },
        { t: 'Task 1: Under the OSPF process, advertise exactly 10.0.12.0/30.', c: S => hasNet(S, 'R2', '10.0.12.0', '0.0.0.3', 0) },
        { t: 'Task 1: Ensure R1 and R3 become OSPF neighbors of R2 (FULL).', c: S => nbrs(S, 'R2', 'R1', 'R3') },
        { t: 'Task 2: Ensure R2 always becomes the DR on both links.', c: S => drOn(S, 'R2', 'e0/0', 'e0/1') },
      ],
      solution: {
        R2: ['enable', 'configure terminal', 'interface range e0/0-1', 'ip ospf priority 255', 'exit', 'router ospf 30', 'router-id 10.22.22.22',
          'network 10.0.12.0 0.0.0.3 area 0', 'network 10.0.23.0 0.0.0.15 area 0', 'end', 'write memory'],
      },
      verify: 'show ip ospf neighbor / show ip ospf interface brief',
      explain: [
        '**와일드카드 마스크** = 255.255.255.255 − 서브넷 마스크. /28(255.255.255.240) → `0.0.0.15`, /30(255.255.255.252) → `0.0.0.3`. "specific prefixes" 이므로 정확히 해당 네트워크만 광고합니다.',
        '**Process ID 는 라우터 로컬 값**이라 R1/R3의 프로세스 번호(여기서는 1)와 달라도 이웃이 됩니다. 이웃 조건은 area, 서브넷/마스크, Hello/Dead 타이머, 인증 등이 같아야 합니다.',
        '**DR 선출**: 인터페이스 priority가 가장 높은 라우터가 DR, 같으면 Router ID가 높은 쪽입니다. "항상 DR" 이 되도록 R2의 두 인터페이스에 `ip ospf priority 255` 를 줍니다. priority 0은 DR/BDR 후보에서 제외됩니다.',
        'DR은 **비선점(non-preemptive)** 입니다. 실제 장비에서 이미 다른 라우터가 DR이면 priority를 올려도 바로 바뀌지 않으므로 `clear ip ospf process` 로 재선출해야 합니다. 그래서 priority를 먼저 설정한 뒤 OSPF를 켜는 순서가 안전합니다.',
        '`router-id` 를 바꾼 뒤에도 실제 장비에서는 프로세스 재시작이 필요하다는 메시지가 나옵니다.',
      ],
    },
    /* ---------------- LAB 3 ---------------- */
    voiceLab({
      title: 'Data/Voice VLAN · LLDP',
      table: [['Data VLAN', '77', 'IT_User_VLAN', 'E0/1 - 2', 'E0/3'], ['Data VLAN', '88', 'HR_User_VLAN', 'E0/3', 'E0/1'], ['Voice VLAN', '177', 'IT_Voice_VLAN', 'E0/1', 'E0/2'], ['Voice VLAN', '188', 'HR_Voice_VLAN', 'E0/3', 'E0/1']],
      tasks: [
        { t: 'Task 1: Configure Sw1 and Sw2 with VLANs 77, 88, 177 and 188 using the names on the topology.', c: S => ['Sw1', 'Sw2'].every(id => vlanNamed(S, id, 77, 'IT_User_VLAN') && vlanNamed(S, id, 88, 'HR_User_VLAN') && vlanNamed(S, id, 177, 'IT_Voice_VLAN') && vlanNamed(S, id, 188, 'HR_Voice_VLAN')) },
        { t: 'Task 2: Sw1 E0/1 — access VLAN 77, voice VLAN 177.', c: S => isAccess(ifx(S, 'Sw1', 'e0/1'), 77) && hasVoice(ifx(S, 'Sw1', 'e0/1'), 177) },
        { t: 'Task 2: Sw1 E0/2 — access VLAN 77.', c: S => isAccess(ifx(S, 'Sw1', 'e0/2'), 77) },
        { t: 'Task 2: Sw1 E0/3 — access VLAN 88, voice VLAN 188.', c: S => isAccess(ifx(S, 'Sw1', 'e0/3'), 88) && hasVoice(ifx(S, 'Sw1', 'e0/3'), 188) },
        { t: 'Task 2: Sw2 E0/1 — access VLAN 88, voice VLAN 188.', c: S => isAccess(ifx(S, 'Sw2', 'e0/1'), 88) && hasVoice(ifx(S, 'Sw2', 'e0/1'), 188) },
        { t: 'Task 2: Sw2 E0/2 — voice VLAN 177 (access port).', c: S => ifx(S, 'Sw2', 'e0/2').mode === 'access' && ifx(S, 'Sw2', 'e0/2').modeSet && hasVoice(ifx(S, 'Sw2', 'e0/2'), 177) },
        { t: 'Task 2: Sw2 E0/3 — access VLAN 77.', c: S => isAccess(ifx(S, 'Sw2', 'e0/3'), 77) },
        { t: 'Task 3: Configure Sw1 and Sw2 for neighbor discovery using LLDP.', c: S => lldpPair(S, 'Sw1', 'Sw2') },
      ],
      solution: {
        Sw1: ['enable', 'configure terminal', 'vlan 77', 'name IT_User_VLAN', 'vlan 88', 'name HR_User_VLAN', 'vlan 177', 'name IT_Voice_VLAN', 'vlan 188', 'name HR_Voice_VLAN', 'exit',
          'interface range e0/1-2', 'switchport mode access', 'switchport access vlan 77', 'interface e0/1', 'switchport voice vlan 177',
          'interface e0/3', 'switchport mode access', 'switchport access vlan 88', 'switchport voice vlan 188', 'exit', 'lldp run', 'end', 'write memory'],
        Sw2: ['enable', 'configure terminal', 'vlan 77', 'name IT_User_VLAN', 'vlan 88', 'name HR_User_VLAN', 'vlan 177', 'name IT_Voice_VLAN', 'vlan 188', 'name HR_Voice_VLAN', 'exit',
          'interface e0/1', 'switchport mode access', 'switchport access vlan 88', 'switchport voice vlan 188', 'interface e0/2', 'switchport mode access', 'switchport voice vlan 177',
          'interface e0/3', 'switchport mode access', 'switchport access vlan 77', 'exit', 'lldp run', 'end', 'write memory'],
      },
      explain: [
        '표를 **포트 기준**으로 다시 정리하면 실수가 줄어듭니다. Sw1: E0/1 = data 77 + voice 177, E0/2 = data 77, E0/3 = data 88 + voice 188. Sw2: E0/1 = data 88 + voice 188, E0/2 = voice 177, E0/3 = data 77.',
        '**음성 VLAN**은 access 포트에 `switchport voice vlan <id>` 로 추가합니다. IP 전화기는 음성 트래픽을 voice VLAN 태그(802.1Q)로, 뒤에 연결된 PC 트래픽은 태그 없이 data(access) VLAN으로 보냅니다.',
        'VLAN 이름은 대소문자와 밑줄까지 **정확히** 일치해야 채점됩니다.',
        '**LLDP**는 Cisco 장비에서 기본적으로 꺼져 있으므로 전역 설정 `lldp run` 이 필요합니다. 인터페이스의 `lldp transmit` / `lldp receive` 는 기본값이 켜짐이라 따로 입력하지 않아도 됩니다. (원본 정답은 인터페이스 명령만 적었지만, 전역 `lldp run` 없이는 동작하지 않습니다.)',
        '확인: `show vlan brief`(음성 VLAN에도 포트가 표시됨), `show interfaces e0/1 switchport` 의 Voice VLAN 항목, `show lldp neighbors`.',
      ],
    }),
    /* ---------------- LAB 4 ---------------- */
    addrLab({
      port: 'e0/1', v4net: '10.12.18.24/29', mask: '255.255.255.248', r1: '10.12.18.25', r2: '10.12.18.30',
      v6net: '2001:db8:12::C/126', len: 126, r1v6: '2001:db8:12::d', r2v6: '2001:db8:12::f',
      explain: [
        '**IPv4 /29** = 블록 크기 8. 10.12.18.24/29 의 범위는 .24(네트워크) ~ .31(브로드캐스트) 이므로 첫 호스트 **.25**, 마지막 호스트 **.30**, 마스크는 255.255.255.248 입니다.',
        '**IPv6 /126** = 마지막 2비트가 호스트 영역이라 주소 4개. 2001:db8:12::C/126 의 범위는 ::C ~ ::F 입니다.',
        'IPv6에는 브로드캐스트가 없어 마지막 주소 **::F** 도 사용할 수 있습니다. 첫 주소 ::C 는 서브넷-라우터 애니캐스트 주소로 예약되어 있어 첫 사용 가능 주소는 **::D** 로 봅니다.',
        '`ipv6 enable` 은 링크-로컬 주소(FE80::)를 자동으로 만듭니다. 글로벌 주소를 넣으면 자동으로 켜지지만 문제 해설과 같이 함께 입력해도 됩니다.',
        '토폴로지의 링크는 **E0/1** 입니다. (원본 정답은 E0/0으로 적혀 있지만 토폴로지 기준으로 E0/1에 설정해야 합니다.)',
      ],
    }),
    /* ---------------- LAB 5 ---------------- */
    addrLab({
      port: 'e0/0', v4net: '10.10.24.0/28', mask: '255.255.255.240', r1: '10.10.24.1', r2: '10.10.24.14',
      v6net: '2001:db8:18::/125', len: 125, r1v6: '2001:db8:18::1', r2v6: '2001:db8:18::7',
      explain: [
        '**IPv4 /28** = 블록 크기 16. 10.10.24.0/28 → .0(네트워크) ~ .15(브로드캐스트). 첫 호스트 **.1**, 마지막 호스트 **.14**, 마스크 255.255.255.240.',
        '**IPv6 /125** = 호스트 비트 3개 → 주소 8개(::0 ~ ::7). 첫 사용 가능 **::1**(::0은 서브넷-라우터 애니캐스트), 마지막 **::7**(IPv6는 브로드캐스트가 없음).',
        'IPv4에서는 마지막 주소가 브로드캐스트라 빼야 하지만 IPv6에서는 빼지 않는다는 차이가 핵심입니다.',
        '확인: `show ipv6 interface brief`, `ping 2001:db8:18::7`.',
      ],
    }),
    /* ---------------- LAB 6 ---------------- */
    {
      title: 'Access VLAN · LLDP', topic: 'VLAN · LLDP',
      intro: 'Complete the tasks below.',
      table: [['R1', 'VLAN 15', '172.16.15.1'], ['R2', 'VLAN 66', '192.168.66.1'], ['PC1', 'VLAN 15', '172.16.15.10'], ['PC2', 'VLAN 66', '192.168.66.50']],
      tableHead: ['Device', 'VLAN', 'IP Address'],
      setup: () => {
        const S = build([['R1', 'R', 200, 60], ['R2', 'R', 620, 60], ['SW-1', 'S', 200, 220], ['SW-2', 'S', 620, 220], ['PC1', 'P', 200, 380], ['PC2', 'P', 620, 380]],
          [['R1', 'e0/0', 'SW-1', 'e0/2'], ['R2', 'e0/0', 'SW-2', 'e0/2'], ['SW-1', 'e0/0', 'SW-2', 'e0/0'], ['SW-1', 'e0/1', 'PC1', 'NIC'], ['SW-2', 'e0/1', 'PC2', 'NIC']]);
        rip(S, 'R1', 'e0/0', '172.16.15.1', '255.255.255.0'); rip(S, 'R2', 'e0/0', '192.168.66.1', '255.255.255.0');
        access(S, 'SW-1', 'e0/2', 15); access(S, 'SW-2', 'e0/2', 66);
        trunk(S, 'SW-1', 'e0/0'); trunk(S, 'SW-2', 'e0/0');
        pc(S, 'PC1', '172.16.15.10', '255.255.255.0', '172.16.15.1'); pc(S, 'PC2', '192.168.66.50', '255.255.255.0', '192.168.66.1');
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure SW-1 with VLAN 15 and label it exactly as OPS.', c: S => vlanNamed(S, 'SW-1', 15, 'OPS') },
        { t: 'Task 1: Configure SW-2 with VLAN 66 and label it exactly as ENGINEERING.', c: S => vlanNamed(S, 'SW-2', 66, 'ENGINEERING') },
        { t: 'Task 2: Configure the switch port connecting to PC1.', c: S => isAccess(ifx(S, 'SW-1', 'e0/1'), 15) },
        { t: 'Task 2: Configure the switch port connecting to PC2.', c: S => isAccess(ifx(S, 'SW-2', 'e0/1'), 66) },
        { t: 'Task 3: Configure SW-1 and SW-2 for neighbor discovery using LLDP.', c: S => lldpPair(S, 'SW-1', 'SW-2') },
        { t: 'Verify: PC1 can ping R1 (172.16.15.1) and PC2 can ping R2 (192.168.66.1).', c: S => C.canPing(S, 'PC1', '172.16.15.1') && C.canPing(S, 'PC2', '192.168.66.1') },
      ],
      solution: {
        'SW-1': ['enable', 'configure terminal', 'lldp run', 'vlan 15', 'name OPS', 'exit', 'interface e0/1', 'switchport mode access', 'switchport access vlan 15', 'end', 'write memory'],
        'SW-2': ['enable', 'configure terminal', 'lldp run', 'vlan 66', 'name ENGINEERING', 'exit', 'interface e0/1', 'switchport mode access', 'switchport access vlan 66', 'end', 'write memory'],
      },
      verify: 'show vlan brief / show lldp neighbors',
      explain: [
        'VLAN 이름은 "exactly" 조건이므로 **대문자 그대로** OPS, ENGINEERING 으로 입력합니다.',
        'PC 연결 포트는 `switchport mode access` 로 고정한 뒤 `switchport access vlan` 으로 VLAN을 지정합니다. mode를 지정하지 않으면 DTP(dynamic) 상태가 남아 채점에서 감점될 수 있습니다.',
        '이 시뮬레이터에서는 라우터 쪽 포트(E0/2)가 이미 VLAN 15/66에 할당되어 있지만 VLAN이 아직 없어 **비활성(inactive)** 상태입니다. VLAN을 만들면 바로 통신이 됩니다. VLAN 데이터베이스에 없는 VLAN에 할당된 포트는 트래픽을 전달하지 않는다는 점을 기억하세요.',
        '**LLDP**는 전역 `lldp run` 으로 켭니다. 양쪽 스위치 모두 켜야 서로 이웃으로 보입니다.',
        '원본 정답에 있는 E0/2의 `no cdp enable`, E0/0의 trunk 설정은 문제 요구사항이 아니므로 필수가 아닙니다.',
      ],
    },
    /* ---------------- LAB 7 ---------------- */
    lacpLab({
      group: 10, allowed: [10, 30], modes: ['active', 'active'],
      task3: 'Both links must negotiate (both switches initiate LACP).',
      explain: [
        '**트렁크 설정 순서**: 이 스위치(IOL L3 스위치)는 캡슐화를 자동으로 정하지 않으므로 `switchport trunk encapsulation dot1q` 를 먼저 입력해야 `switchport mode trunk` 가 받아들여집니다. 순서를 바꾸면 "Command rejected" 메시지가 나옵니다.',
        '`switchport trunk allowed vlan 10,30` 으로 VLAN 10과 30만 허용합니다.',
        '"Both links must negotiate" → 양쪽 모두 LACP 협상을 먼저 시작하는 **active** 모드입니다. (passive는 상대가 시작해야만 응답)',
        '`interface range e0/0-1` 에서 trunk 설정과 `channel-group 10 mode active` 를 함께 입력하면 Port-channel10이 자동 생성되고 멤버 설정이 복사됩니다.',
        '확인: `show etherchannel summary` 에서 Po10(SU), 멤버 (P). PC1↔PC2(VLAN 10), PC3↔PC4(VLAN 30) ping이 되어야 합니다.',
      ],
    }),
    /* ---------------- LAB 8 ---------------- */
    {
      title: 'LACP Po12', topic: 'Trunking · EtherChannel',
      intro: 'Complete the tasks below.',
      setup: () => {
        const S = build([['SW-1', 'S', 230, 90], ['SW-2', 'S', 590, 90], ['SW-3', 'S', 230, 360], ['SW-4', 'S', 590, 360]],
          [['SW-1', 'e0/0', 'SW-2', 'e0/0'], ['SW-1', 'e0/1', 'SW-2', 'e0/1'], ['SW-1', 'e0/2', 'SW-3', 'e0/2'], ['SW-2', 'e0/2', 'SW-4', 'e0/2'], ['SW-3', 'e0/1', 'SW-4', 'e0/1']]);
        ['SW-1', 'SW-2', 'SW-3', 'SW-4'].forEach(id => vlans(S, id, { 12: 'VLAN0012', 22: 'VLAN0022' }));
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure 802.1q trunks on SW-1 E0/0 and E0/1, permitting only VLANs 1, 12 and 22.', c: S => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, 'SW-1', p)) && allowedIs(ifx(S, 'SW-1', p), [1, 12, 22])) },
        { t: 'Task 1: Configure 802.1q trunks on SW-2 E0/0 and E0/1, permitting only VLANs 1, 12 and 22.', c: S => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, 'SW-2', p)) && allowedIs(ifx(S, 'SW-2', p), [1, 12, 22])) },
        { t: 'Task 2: Configure SW-1 port E0/2 as an 802.1q trunk that only permits VLANs 12 and 22.', c: S => isTrunk(ifx(S, 'SW-1', 'e0/2')) && allowedIs(ifx(S, 'SW-1', 'e0/2'), [12, 22]) },
        { t: 'Task 3: Using LACP, bundle SW-1 E0/0-1 into Port-channel 12 (both links must negotiate).', c: S => bundled(S, 'SW-1', ['e0/0', 'e0/1'], 12, 'active') },
        { t: 'Task 3: Using LACP, bundle SW-2 E0/0-1 into Port-channel 12 (both links must negotiate).', c: S => bundled(S, 'SW-2', ['e0/0', 'e0/1'], 12, 'active') },
        { t: 'Verify: Po12 is up with both members bundled (P).', c: S => bundleUp(S, 'SW-1', ['e0/0', 'e0/1']) },
      ],
      solution: {
        'SW-1': ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk allowed vlan 1,12,22', 'channel-group 12 mode active',
          'interface e0/2', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk allowed vlan 12,22', 'end', 'write memory'],
        'SW-2': ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk allowed vlan 1,12,22', 'channel-group 12 mode active', 'end', 'write memory'],
      },
      verify: 'show etherchannel summary / show interfaces trunk',
      explain: [
        'Task 1과 Task 3은 같은 포트(E0/0-1)이므로 `interface range e0/0-1` 한 번에 trunk와 channel-group을 함께 설정하면 편합니다.',
        '허용 VLAN에 **VLAN 1**도 포함되는 점에 주의하세요. 1,12,22 세 개를 모두 적어야 합니다.',
        'Task 2의 SW-1 E0/2는 기본이 access 포트이므로 trunk로 바꾸는 명령(`encapsulation dot1q` → `mode trunk`)이 필요합니다. 원본 정답은 allowed만 적혀 있지만 "802.1q trunk port" 조건을 만족하려면 trunk 설정이 반드시 들어가야 합니다.',
        '"Both links must negotiate" → 양쪽 모두 `mode active`.',
      ],
    },
    /* ---------------- LAB 9 ---------------- */
    {
      title: 'VLAN · LLDP Restriction', topic: 'VLAN · LLDP',
      intro: 'Complete the tasks below. R1 is already configured for inter-VLAN routing.',
      table: [['e0/0.35', '35', '10.35.1.1'], ['e0/1.39', '39', '10.39.1.1'], ['PC1', '35', '10.35.1.99'], ['PC2', '39', '10.39.1.99']],
      tableHead: ['Interface', 'VLAN', 'IP Address'],
      setup: () => {
        const S = build([['R1', 'R', 410, 60], ['SW-1', 'S', 220, 220], ['SW-2', 'S', 600, 220], ['PC1', 'P', 220, 380], ['PC2', 'P', 600, 380]],
          [['R1', 'e0/0', 'SW-1', 'e0/0'], ['R1', 'e0/1', 'SW-2', 'e0/0'], ['SW-1', 'e0/1', 'SW-2', 'e0/1'], ['SW-1', 'e0/2', 'PC1', 'NIC'], ['SW-2', 'e0/2', 'PC2', 'NIC']]);
        sub(S, 'R1', 'e0/0', 35, '10.35.1.1', '255.255.255.0'); sub(S, 'R1', 'e0/1', 39, '10.39.1.1', '255.255.255.0');
        trunk(S, 'SW-1', 'e0/0', 'e0/1'); trunk(S, 'SW-2', 'e0/0', 'e0/1');
        pc(S, 'PC1', '10.35.1.99', '255.255.255.0', '10.35.1.1'); pc(S, 'PC2', '10.39.1.99', '255.255.255.0', '10.39.1.1');
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure SW-1 with VLAN 35 and label it exactly as SALES.', c: S => vlanNamed(S, 'SW-1', 35, 'SALES') },
        { t: 'Task 1: Configure SW-2 with VLAN 39 and label it exactly as MARKETING.', c: S => vlanNamed(S, 'SW-2', 39, 'MARKETING') },
        { t: 'Task 2: Configure the switch port connecting to PC1.', c: S => isAccess(ifx(S, 'SW-1', 'e0/2'), 35) },
        { t: 'Task 2: Configure the switch port connecting to PC2.', c: S => isAccess(ifx(S, 'SW-2', 'e0/2'), 39) },
        { t: 'Task 3: Configure SW-1 and SW-2 for neighbor discovery using LLDP.', c: S => lldpPair(S, 'SW-1', 'SW-2') },
        { t: 'Task 3: Disable LLDP in both directions on the interface connecting to PC1.', c: S => ifx(S, 'SW-1', 'e0/2').lldpTx === false && ifx(S, 'SW-1', 'e0/2').lldpRx === false },
        { t: 'Verify: PC1 can ping its gateway and PC2 (inter-VLAN routing via R1).', c: S => C.canPing(S, 'PC1', '10.35.1.1') && C.canPing(S, 'PC1', '10.39.1.99') },
      ],
      solution: {
        'SW-1': ['enable', 'configure terminal', 'lldp run', 'vlan 35', 'name SALES', 'exit', 'interface e0/2', 'switchport mode access', 'switchport access vlan 35', 'no lldp transmit', 'no lldp receive', 'end', 'write memory'],
        'SW-2': ['enable', 'configure terminal', 'lldp run', 'vlan 39', 'name MARKETING', 'exit', 'interface e0/2', 'switchport mode access', 'switchport access vlan 39', 'end', 'write memory'],
      },
      verify: 'show vlan brief / show lldp interface / show lldp neighbors',
      explain: [
        'LLDP는 **전역(`lldp run`)** 으로 켜고, 특정 인터페이스에서는 `no lldp transmit`(송신 중지)와 `no lldp receive`(수신 중지)를 **둘 다** 입력해야 "both directions" 조건이 충족됩니다.',
        'PC1은 SW-1 **E0/2**에 연결되어 있습니다. E0/1은 SW-2로 가는 링크이므로 헷갈리지 않도록 토폴로지를 꼭 확인하세요.',
        'R1은 서브인터페이스(e0/0.35, e0/1.39)로 VLAN 간 라우팅을 하고 있고, 스위치의 R1 연결 포트는 트렁크입니다. VLAN이 스위치에 생성되어야 트렁크로 해당 VLAN 프레임이 전달됩니다.',
        '원본 정답의 `no cdp run` 은 요구사항이 아니므로 선택 사항입니다.',
        '확인: `show lldp interface e0/2` 에서 Tx/Rx disabled, `show lldp neighbors` 에서 상대 스위치 확인.',
      ],
    },
    /* ---------------- LAB 10 ---------------- */
    addrLab({
      port: 'e0/1', v4net: '172.16.16.32/29', mask: '255.255.255.248', r1: '172.16.16.33', r2: '172.16.16.38',
      v6net: '2001:db8:12::34/126', len: 126, r1v6: '2001:db8:12::35', r2v6: '2001:db8:12::37',
      explain: [
        '**172.16.16.32/29** → .32 ~ .39. 첫 호스트 **.33**, 마지막 호스트 **.38**(.39는 브로드캐스트).',
        '**2001:db8:12::34/126** → 마지막 16진수 자리 0x34 = 0011 0100, 하위 2비트가 호스트 → ::34 ~ ::37. 첫 사용 가능 **::35**, 마지막 **::37**.',
        '16진수 계산이 헷갈리면 마지막 hextet을 10진수로 바꿔 생각하세요. 0x34 = 52, /126 블록은 4개씩 → 52~55 = 0x34~0x37.',
        '토폴로지 링크는 **E0/1** 입니다(원본 정답의 E0/0 표기는 토폴로지와 다름).',
      ],
    }),
    /* ---------------- LAB 11 ---------------- */
    {
      title: 'Voice VLAN · LLDP · CDP', topic: 'VLAN · LLDP · CDP',
      intro: 'Complete the tasks below. R1 already routes VLAN 10 (10.10.1.1) and VLAN 30 (192.168.30.1).',
      table: [['IP Phone', 'VLAN 11', '10.11.1.10'], ['PC1', 'VLAN 10', '10.10.1.10'], ['PC2', 'VLAN 30', '192.168.30.10']],
      tableHead: ['Device', 'VLAN', 'IP Address'],
      setup: () => {
        const S = build([['R1', 'R', 220, 38], ['SW-1', 'S', 220, 165], ['SW-2', 'S', 600, 165], ['Phone', 'H', 220, 290], ['PC1', 'P', 220, 398], ['PC2', 'P', 600, 320]],
          [['R1', 'e0/0', 'SW-1', 'e0/2'], ['SW-1', 'e0/0', 'SW-2', 'e0/0'], ['SW-1', 'e0/1', 'Phone', 'SW'], ['Phone', 'PC', 'PC1', 'NIC'], ['SW-2', 'e0/1', 'PC2', 'NIC']]);
        sub(S, 'R1', 'e0/0', 10, '10.10.1.1', '255.255.255.0'); sub(S, 'R1', 'e0/0', 30, '192.168.30.1', '255.255.255.0');
        trunk(S, 'SW-1', 'e0/0', 'e0/2'); trunk(S, 'SW-2', 'e0/0');
        vlans(S, 'SW-1', { 30: 'VLAN0030' }); vlans(S, 'SW-2', { 10: 'VLAN0010', 30: 'VLAN0030' });
        pc(S, 'Phone', '10.11.1.10', '255.255.255.0');
        pc(S, 'PC1', '10.10.1.10', '255.255.255.0', '10.10.1.1'); pc(S, 'PC2', '192.168.30.10', '255.255.255.0', '192.168.30.1');
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure SW-1 port E0/1 to use voice (VLAN 11) and data (VLAN 10).', c: S => isAccess(ifx(S, 'SW-1', 'e0/1'), 10) && hasVoice(ifx(S, 'SW-1', 'e0/1'), 11) },
        { t: 'Task 1: Configure SW-2 E0/1 as an end-user port for PC2.', c: S => isAccess(ifx(S, 'SW-2', 'e0/1'), 30) },
        { t: 'Task 2: Configure SW-1 with VLAN 10 using the name "Engineering".', c: S => vlanNamed(S, 'SW-1', 10, 'Engineering') },
        { t: 'Task 3: Configure SW-1 and SW-2 for neighbor discovery using LLDP.', c: S => lldpPair(S, 'SW-1', 'SW-2') },
        { t: "Task 4: Disable CDP on SW-1's link to R1 (keep CDP running elsewhere).", c: S => ifx(S, 'SW-1', 'e0/2').cdp === false && dev(S, 'SW-1').cdp },
        { t: 'Verify: PC1 can ping 10.10.1.1 and PC2 can ping 192.168.30.1.', c: S => C.canPing(S, 'PC1', '10.10.1.1') && C.canPing(S, 'PC2', '192.168.30.1') },
      ],
      solution: {
        'SW-1': ['enable', 'configure terminal', 'vlan 10', 'name Engineering', 'exit', 'interface e0/1', 'switchport mode access', 'switchport access vlan 10', 'switchport voice vlan 11',
          'interface e0/2', 'no cdp enable', 'exit', 'lldp run', 'end', 'write memory'],
        'SW-2': ['enable', 'configure terminal', 'interface e0/1', 'switchport mode access', 'switchport access vlan 30', 'exit', 'lldp run', 'end', 'write memory'],
      },
      verify: 'show interfaces switchport / show lldp neighbors / show cdp interface / show cdp neighbors',
      explain: [
        'SW-1 E0/1에는 **IP 전화기 → PC1** 순서로 연결되어 있습니다. 전화기는 voice VLAN 11(태그), 전화기 뒤의 PC1은 data VLAN 10(태그 없음)을 씁니다. 그래서 한 포트에 `access vlan 10` + `voice vlan 11` 을 함께 설정합니다.',
        '"end-user port" 는 access 포트라는 뜻입니다. PC2는 VLAN 30이므로 `switchport mode access`, `switchport access vlan 30`.',
        '**CDP를 특정 링크에서만 끄기**: 인터페이스에서 `no cdp enable`. 전역 `no cdp run` 을 쓰면 모든 포트에서 꺼지므로 조건에 맞지 않습니다.',
        'LLDP는 양쪽 스위치에서 `lldp run`.',
        '확인: `show cdp neighbors` 에서 R1이 더 이상 보이지 않아야 하고, `show interfaces e0/1 switchport` 에서 Access VLAN 10 / Voice VLAN 11.',
      ],
    },
    /* ---------------- LAB 12 ---------------- */
    voiceLab({
      title: 'VLAN 77 / 177',
      table: [['Data VLAN', '77', 'User_VLAN', 'E0/1 - 3', 'E0/1 - 3'], ['Voice VLAN', '177', 'Voice_VLAN', 'E0/1 - 3', 'E0/1 - 3']],
      tasks: voiceTasks(77, 'User_VLAN', 177, 'Voice_VLAN'),
      solution: voiceSolution(77, 'User_VLAN', 177, 'Voice_VLAN'),
      explain: [
        '두 스위치 모두 VLAN 77(User_VLAN), 177(Voice_VLAN)을 만들고 E0/1~E0/3을 data 77 + voice 177로 설정합니다.',
        '`interface range e0/1-3` 을 쓰면 세 포트를 한 번에 설정할 수 있습니다.',
        '원본 정답의 VLAN 177 이름은 "Voice_LAN" 으로 오타가 있습니다. 토폴로지 표 기준인 **Voice_VLAN** 이 맞습니다.',
        'LLDP는 전역 `lldp run`. 인터페이스 `lldp transmit/receive` 는 기본값이 켜짐입니다.',
        '원본 정답의 E0/0 트렁크 설정은 요구사항이 아니므로 선택 사항입니다.',
      ],
    }),
    /* ---------------- LAB 13 ---------------- */
    addrLab({
      port: 'e0/0', v4net: '10.0.12.4/30', mask: '255.255.255.252', r1: '10.0.12.5', r2: '10.0.12.6',
      v6net: '2001:db8:12::/126', len: 126, r1v6: '2001:db8:12::1', r2v6: '2001:db8:12::3',
      explain: [
        '**10.0.12.4/30** → .4 ~ .7. 사용 가능 호스트는 **.5, .6** 두 개뿐입니다.',
        '**2001:db8:12::/126** → ::0 ~ ::3. 첫 사용 가능 **::1**, 마지막 **::3**.',
        '원본 정답은 R1에 `2001:db8:12::/126`(::0)을 넣었는데, ::0은 서브넷-라우터 애니캐스트 주소라 "first usable host" 로 보기 어렵습니다. 이 실습은 **::1** 을 정답으로 채점합니다.',
        '/30, /126처럼 주소가 4개인 서브넷은 라우터 간 point-to-point 링크에 자주 쓰입니다.',
      ],
    }),
    /* ---------------- LAB 14 ---------------- */
    addrLab({
      port: 'e0/0', v4net: '10.0.12.0/27', mask: '255.255.255.224', r1: '10.0.12.1', r2: '10.0.12.30',
      v6net: '2001:db8:12::/122', len: 122, r1v6: '2001:db8:12::1', r2v6: '2001:db8:12::3f',
      explain: [
        '**10.0.12.0/27** → 블록 32, .0 ~ .31. 첫 호스트 **.1**, 마지막 호스트 **.30**, 마스크 255.255.255.224.',
        '**IPv6 /122** → 호스트 비트 6개 = 64개 주소(::0 ~ ::3F). 첫 사용 가능 **::1**, 마지막 **::3F**.',
        '원본 정답은 R2에 `::30` 을 넣었지만 이는 IPv4 답(.30)을 그대로 옮긴 것으로 보입니다. /122의 마지막 주소는 0x3F(=63)입니다. 이 실습은 **::3F** 로 채점합니다.',
        '계산법: 128 − 122 = 6비트 → 2^6 = 64 → 0부터 63(0x3F).',
      ],
    }),
    /* ---------------- LAB 15 ---------------- */
    {
      title: 'OSPF Process 122', topic: 'OSPF',
      intro: 'Configure OSPF routing for the network by completing the following tasks. R1 and R3 are already running OSPF in area 0.',
      table: [['R1 Lo0', '10.11.11.11/32'], ['R2 Lo0', '10.22.22.22/32'], ['R3 Lo0', '10.33.33.33/32'], ['R1–R2', '10.0.122.0/30'], ['R1–R3', '10.0.133.0/29'], ['R2–R3', '10.0.223.0/28']],
      setup: () => {
        const S = ospfTriangle({ nets: [{ r1: '10.0.122.1', r2: '10.0.122.2', mask: '255.255.255.252' }, { r1: '10.0.133.1', r3: '10.0.133.3', mask: '255.255.255.248' }, { r3: '10.0.223.3', r2: '10.0.223.2', mask: '255.255.255.240' }], lo: { R1: '10.11.11.11', R2: '10.22.22.22', R3: '10.33.33.33' } });
        ospf(S, 'R1', 1, [['10.0.122.0', '0.0.0.3', 0], ['10.0.133.0', '0.0.0.7', 0], ['10.11.11.11', '0.0.0.0', 0]]);
        ospf(S, 'R3', 1, [['10.0.133.0', '0.0.0.7', 0], ['10.0.223.0', '0.0.0.15', 0], ['10.33.33.33', '0.0.0.0', 0]]);
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure OSPF on R2 using process ID 122.', c: S => !!dev(S, 'R2').ospf && dev(S, 'R2').ospf.pid === 122 },
        { t: 'Task 1: Use the Lo0 IP address as the router ID.', c: S => dev(S, 'R2').ospf && C.routerId(S, 'R2') === '10.22.22.22' },
        { t: 'Task 1: Under the OSPF process, advertise exactly 10.0.223.0/28.', c: S => hasNet(S, 'R2', '10.0.223.0', '0.0.0.15', 0) },
        { t: 'Task 1: Under the OSPF process, advertise exactly 10.0.122.0/30.', c: S => hasNet(S, 'R2', '10.0.122.0', '0.0.0.3', 0) },
        { t: 'Task 1: Ensure R1 and R3 become OSPF neighbors of R2 (FULL).', c: S => nbrs(S, 'R2', 'R1', 'R3') },
        { t: 'Task 2: Ensure R2 always becomes the DR.', c: S => drOn(S, 'R2', 'e0/0', 'e0/1') },
      ],
      solution: {
        R2: ['enable', 'configure terminal', 'interface range e0/0-1', 'ip ospf priority 255', 'exit', 'router ospf 122', 'router-id 10.22.22.22',
          'network 10.0.122.0 0.0.0.3 area 0', 'network 10.0.223.0 0.0.0.15 area 0', 'end', 'write memory'],
      },
      verify: 'show ip ospf neighbor / show ip ospf interface brief',
      explain: [
        'LAB 2와 같은 유형입니다. Router ID는 "Lo0 IP" 이므로 **10.22.22.22** 를 `router-id` 로 명시합니다. (Loopback이 있으면 자동 선택되기도 하지만, 시험에서는 명시하는 것이 안전합니다.)',
        '와일드카드: /30 → `0.0.0.3`, /28 → `0.0.0.15`. 두 링크 외의 네트워크(Lo0 등)는 광고하라는 조건이 없으므로 넣지 않습니다.',
        '"Always becomes the DR" → R2 두 인터페이스에 `ip ospf priority 255`(최대값). DR은 비선점이라 실제 장비에서는 `clear ip ospf process` 가 필요할 수 있습니다.',
        '확인: R1/R3에서 `show ip ospf neighbor` 를 보면 R2(10.22.22.22)가 **FULL/DR** 로 표시되어야 합니다.',
      ],
    },
    /* ---------------- LAB 16 ---------------- */
    {
      title: 'OSPF Interface Mode', topic: 'OSPF',
      intro: 'Configure OSPF routing for the network by completing the following tasks. R2 and R3 are already running OSPF in area 0.',
      table: [['R1 Lo0', '10.1.1.1/32'], ['R2 Lo0', '10.2.2.2/32'], ['R3 Lo0', '10.3.3.3/32'], ['R1 E0/0 – R2', '10.0.12.0/30'], ['R1 E0/1 – R3', '10.0.13.0/29'], ['R2–R3', '10.0.23.0/28']],
      setup: () => {
        const S = ospfTriangle({ nets: [{ r1: '10.0.12.1', r2: '10.0.12.2', mask: '255.255.255.252' }, { r1: '10.0.13.1', r3: '10.0.13.3', mask: '255.255.255.248' }, { r3: '10.0.23.3', r2: '10.0.23.2', mask: '255.255.255.240' }], lo: { R1: '10.1.1.1', R2: '10.2.2.2', R3: '10.3.3.3' } });
        ospf(S, 'R2', 1, [['10.0.12.0', '0.0.0.3', 0], ['10.0.23.0', '0.0.0.15', 0], ['10.2.2.2', '0.0.0.0', 0]]);
        ospf(S, 'R3', 1, [['10.0.13.0', '0.0.0.7', 0], ['10.0.23.0', '0.0.0.15', 0], ['10.3.3.3', '0.0.0.0', 0]]);
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure OSPF on R1 using process ID 30.', c: S => !!dev(S, 'R1').ospf && dev(S, 'R1').ospf.pid === 30 },
        { t: 'Task 1: Use the E0/0 IP address as the router ID.', c: S => dev(S, 'R1').ospf && dev(S, 'R1').ospf.rid === '10.0.12.1' },
        { t: 'Task 2: Enable OSPF directly on the relevant interfaces (E0/0 and E0/1) in area 0.', c: S => ['e0/0', 'e0/1'].every(p => { const a = ifx(S, 'R1', p).ospfArea; return a && a.pid === 30 && a.area === '0'; }) },
        { t: 'Task 2: Establish neighbor adjacencies with R2 and R3 (FULL).', c: S => nbrs(S, 'R1', 'R2', 'R3') },
        { t: 'Task 2: Ensure R1 always becomes the DR.', c: S => drOn(S, 'R1', 'e0/0', 'e0/1') },
      ],
      solution: {
        R1: ['enable', 'configure terminal', 'router ospf 30', 'router-id 10.0.12.1', 'exit', 'interface range e0/0-1', 'ip ospf priority 255', 'ip ospf 30 area 0', 'end', 'write memory'],
      },
      verify: 'show ip ospf neighbor / show ip ospf interface / show ip protocols',
      explain: [
        '**인터페이스 방식 OSPF**: `network` 문 대신 인터페이스에서 `ip ospf <process-id> area <area-id>` 로 직접 활성화합니다. "enabling OSPF directly on the relevant interfaces" 가 바로 이 방법입니다.',
        'Router ID는 E0/0의 IP **10.0.12.1** 입니다. Loopback(10.1.1.1)이 있으면 자동 선출 시 Loopback이 우선되므로 반드시 `router-id 10.0.12.1` 로 직접 지정해야 합니다.',
        '"R1 always becomes the DR" → E0/0, E0/1에 `ip ospf priority 255`.',
        '확인: `show ip protocols` 에 "Routing on Interfaces Configured Explicitly", `show ip ospf interface e0/0` 에 "Attached via Interface Enable", State DR.',
      ],
    },
    /* ---------------- LAB 17 ---------------- */
    {
      title: 'Native VLAN 99 · Po20', topic: 'Trunking · EtherChannel',
      intro: 'Complete the tasks below.',
      table: [['PC1', '10.2.2.10/24', 'Sw1 e0/2', '110'], ['PC2', '10.2.2.20/24', 'Sw2 e0/2', '110']],
      tableHead: ['Name', 'IP Address', 'Interface', 'VLAN'],
      setup: () => {
        const S = build([['Sw1', 'S', 230, 250], ['Sw2', 'S', 590, 250], ['PC1', 'P', 230, 80], ['PC2', 'P', 590, 80]],
          [['Sw1', 'e0/0', 'Sw2', 'e0/0'], ['Sw1', 'e0/1', 'Sw2', 'e0/1'], ['Sw1', 'e0/2', 'PC1', 'NIC'], ['Sw2', 'e0/2', 'PC2', 'NIC']]);
        ['Sw1', 'Sw2'].forEach(id => { vlans(S, id, { 99: 'VLAN0099', 110: 'VLAN0110' }); access(S, id, 'e0/2', 110); });
        pc(S, 'PC1', '10.2.2.10', '255.255.255.0'); pc(S, 'PC2', '10.2.2.20', '255.255.255.0');
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure 802.1q trunks between Sw1 and Sw2 on ports E0/0 and E0/1.', c: S => ['Sw1', 'Sw2'].every(id => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, id, p)))) },
        { t: 'Task 1: Add VLAN 99 as the native VLAN on the trunks.', c: S => ['Sw1', 'Sw2'].every(id => ['e0/0', 'e0/1'].every(p => ifx(S, id, p).native === 99)) },
        { t: 'Task 1: Only permit VLAN 99 and 110 across the trunks.', c: S => ['Sw1', 'Sw2'].every(id => ['e0/0', 'e0/1'].every(p => allowedIs(ifx(S, id, p), [99, 110]))) },
        { t: 'Task 2: Using LACP, bundle E0/0 and E0/1 into Port-channel 20 on both switches (both links must negotiate).', c: S => bundled(S, 'Sw1', ['e0/0', 'e0/1'], 20, 'active') && bundled(S, 'Sw2', ['e0/0', 'e0/1'], 20, 'active') },
        { t: 'Verify: Po20 is up and PC1 can ping PC2.', c: S => bundleUp(S, 'Sw1', ['e0/0', 'e0/1']) && C.canPing(S, 'PC1', '10.2.2.20') },
      ],
      solution: {
        Sw1: ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk native vlan 99', 'switchport trunk allowed vlan 99,110', 'channel-group 20 mode active', 'end', 'write memory'],
        Sw2: ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk native vlan 99', 'switchport trunk allowed vlan 99,110', 'channel-group 20 mode active', 'end', 'write memory'],
      },
      verify: 'show interfaces trunk / show etherchannel summary',
      explain: [
        '문제는 "**Only permit VLAN 99 and 110**" 이므로 허용 목록은 `99,110` 입니다. 원본 정답은 110만 허용했는데, 그러면 native VLAN 99가 트렁크에서 차단되어 조건과 맞지 않습니다.',
        'Native VLAN은 양쪽 트렁크에서 **반드시 같아야** 합니다. 다르면 native VLAN mismatch가 발생하고 EtherChannel 멤버 설정 불일치로 묶이지 않을 수 있습니다.',
        'EtherChannel은 멤버 포트들의 trunk 모드, native VLAN, allowed VLAN이 모두 같아야 형성됩니다. range로 한 번에 설정하는 이유입니다.',
        '"Both links must negotiate" → 양쪽 `mode active`.',
      ],
    },
    /* ---------------- LAB 18 ---------------- */
    voiceLab({
      title: 'VLAN 100 / 102 · LLDP · CDP',
      table: [['Data VLAN', '100', 'Engineering', 'E0/1 - 3', 'E0/1 - 3'], ['Voice VLAN', '102', 'Engineering_Voice', 'E0/1 - 3', 'E0/1 - 3']],
      tasks: voiceTasks(100, 'Engineering', 102, 'Engineering_Voice').concat([
        { t: "Task 4: Disable CDP on Sw1 and Sw2's E0/0 interfaces.", c: S => ['Sw1', 'Sw2'].every(id => ifx(S, id, 'e0/0').cdp === false) },
      ]),
      solution: voiceSolution(100, 'Engineering', 102, 'Engineering_Voice', true),
      verify: 'show vlan brief / show lldp neighbors / show cdp interface',
      explain: [
        'VLAN 100 Engineering, 102 Engineering_Voice를 양쪽에 만들고 E0/1~3에 data/voice VLAN을 지정합니다.',
        '**CDP 비활성화는 E0/0 인터페이스에서만** `no cdp enable`. 전역 `no cdp run` 은 범위가 너무 넓습니다.',
        'LLDP는 전역 `lldp run`. CDP를 끈 링크(E0/0)에서도 LLDP는 별개 프로토콜이라 이웃 탐색이 됩니다.',
        '확인: `show cdp interface` 목록에서 Et0/0이 빠져 있어야 하고 `show lldp neighbors` 에는 상대 스위치가 보여야 합니다.',
      ],
    }),
    /* ---------------- LAB 19 ---------------- */
    lacpLab({
      group: 10, allowed: [10, 11, 30], modes: ['active', 'passive'],
      task3: 'Only Sw1 should negotiate (Sw1 initiates LACP, Sw2 only responds).',
      explain: [
        '"Only Sw1 should negotiate" → Sw1 = `active`, Sw2 = `passive`. passive는 상대가 LACP 패킷을 보낼 때만 응답합니다.',
        '허용 VLAN은 10, 11, 30 세 개입니다. VLAN 11은 PC가 없더라도 문제 조건이므로 반드시 포함해야 합니다.',
        '원본 정답처럼 `interface range e0/0-1,po10` 으로 멤버와 Port-channel을 함께 설정해도 됩니다. Port-channel에 한 설정은 멤버에도 적용됩니다.',
        '확인: `show etherchannel summary` → Po10(SU), Protocol LACP, Et0/0(P) Et0/1(P).',
      ],
    }),
    /* ---------------- LAB 20 ---------------- */
    voiceLab({
      title: 'VLAN 201 / 202',
      table: [['Data VLAN', '201', 'Sales', 'E0/1 - 3', 'E0/1 - 3'], ['Voice VLAN', '202', 'Sales_Voice', 'E0/1 - 3', 'E0/1 - 3']],
      tasks: voiceTasks(201, 'Sales', 202, 'Sales_Voice'),
      solution: voiceSolution(201, 'Sales', 202, 'Sales_Voice'),
      explain: [
        'VLAN 201 Sales, 202 Sales_Voice를 두 스위치 모두에 만들고 E0/1~3을 access 201 + voice 202로 설정합니다.',
        '`switchport mode access` 를 먼저 지정하면 포트가 DTP 협상을 하지 않고 access로 고정됩니다.',
        'LLDP는 `lldp run` 으로 전역 활성화합니다.',
        '확인: `show vlan brief` 에서 Et0/1~3이 201과 202 양쪽에 표시됩니다(음성 VLAN 포트도 목록에 나옴).',
      ],
    }),
    /* ---------------- LAB 21 ---------------- */
    addrLab({
      port: 'e0/0', v4net: '192.168.18.16/30', mask: '255.255.255.252', r1: '192.168.18.17', r2: '192.168.18.18',
      v6net: '2001:db8:12::10/126', len: 126, r1v6: '2001:db8:12::11', r2v6: '2001:db8:12::13',
      explain: [
        '**192.168.18.16/30** → .16 ~ .19. 사용 가능 호스트 **.17, .18**.',
        '**2001:db8:12::10/126** → ::10 ~ ::13 (16진수). 첫 사용 가능 **::11**, 마지막 **::13**.',
        'IPv6 주소의 "10" 은 16진수라 10진수 16입니다. /126 블록(4개)은 16~19 → 0x10~0x13.',
      ],
    }),
    /* ---------------- LAB 22 ---------------- */
    {
      title: 'Trunk · Native VLAN 35 · Po12', topic: 'Trunking · EtherChannel',
      intro: 'Complete the tasks below.',
      setup: () => {
        const S = build([['SW-1', 'S', 230, 90], ['SW-2', 'S', 590, 90], ['SW-3', 'S', 410, 360]],
          [['SW-1', 'e0/0', 'SW-2', 'e0/0'], ['SW-1', 'e0/1', 'SW-2', 'e0/1'], ['SW-1', 'e0/2', 'SW-3', 'e0/0'], ['SW-2', 'e0/2', 'SW-3', 'e0/1']]);
        ['SW-1', 'SW-2', 'SW-3'].forEach(id => vlans(S, id, { 35: 'VLAN0035' }));
        return S;
      },
      tasks: [
        { t: 'Task 1: Configure 802.1q trunks between SW-1 and SW-2 on ports E0/0 and E0/1, permitting all VLANs.', c: S => ['SW-1', 'SW-2'].every(id => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, id, p)) && allowedIs(ifx(S, id, p), null))) },
        { t: 'Task 2: Configure SW-1 and SW-2 E0/2 as trunks using VLAN 35 as the native VLAN.', c: S => ['SW-1', 'SW-2'].every(id => isTrunk(ifx(S, id, 'e0/2')) && ifx(S, id, 'e0/2').native === 35) },
        { t: 'Task 2: Configure SW-3 E0/0 and E0/1 as trunks using VLAN 35 as the native VLAN.', c: S => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, 'SW-3', p)) && ifx(S, 'SW-3', p).native === 35) },
        { t: 'Task 3: Using LACP, bundle SW-1 E0/0-1 into Port-channel 12 (only SW-1 should negotiate).', c: S => bundled(S, 'SW-1', ['e0/0', 'e0/1'], 12, 'active') },
        { t: 'Task 3: Bundle SW-2 E0/0-1 into Port-channel 12 (SW-2 must not initiate negotiation).', c: S => bundled(S, 'SW-2', ['e0/0', 'e0/1'], 12, 'passive') },
        { t: 'Verify: Po12 is up with both members bundled (P).', c: S => bundleUp(S, 'SW-1', ['e0/0', 'e0/1']) },
      ],
      solution: {
        'SW-1': ['enable', 'configure terminal', 'interface range e0/0-2', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'interface range e0/0-1', 'channel-group 12 mode active', 'interface e0/2', 'switchport trunk native vlan 35', 'end', 'write memory'],
        'SW-2': ['enable', 'configure terminal', 'interface range e0/0-2', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'interface range e0/0-1', 'channel-group 12 mode passive', 'interface e0/2', 'switchport trunk native vlan 35', 'end', 'write memory'],
        'SW-3': ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk native vlan 35', 'end', 'write memory'],
      },
      verify: 'show interfaces trunk / show etherchannel summary',
      explain: [
        '"Permit all VLANs" 는 기본값(allowed vlan all)이므로 `switchport trunk allowed vlan` 명령을 따로 넣지 않으면 됩니다. 이미 제한되어 있다면 `switchport trunk allowed vlan all` 로 되돌립니다.',
        'Native VLAN 35는 **링크 양끝이 같아야** 합니다. SW-1 E0/2 ↔ SW-3 E0/0, SW-2 E0/2 ↔ SW-3 E0/1 모두 35로 맞춥니다.',
        '"Only SW-1 should negotiate" → SW-1 `active`, SW-2 `passive`.',
        '`interface range e0/0-2` 로 trunk를 먼저 한 번에 만들고, 그다음 e0/0-1에만 channel-group, e0/2에만 native VLAN을 주면 깔끔합니다.',
      ],
    },
  ];

  /* ---------- LAB 7/19 공통 (Sw1-Sw2 + PC 4대) ---------- */
  function lacpLab(o) {
    const al = o.allowed.join(', ');
    return {
      title: o.modes[1] === 'passive' ? 'LACP active/passive Po10' : 'LACP Po10', topic: 'Trunking · EtherChannel',
      intro: 'Complete the tasks below.',
      table: [['PC1', '10.2.2.10', '10'], ['PC2', '10.2.2.20', '10'], ['PC3', '10.3.3.10', '30'], ['PC4', '10.3.3.20', '30']],
      tableHead: ['Name', 'IP Address', 'VLAN'],
      setup: () => {
        const S = build([['Sw1', 'S', 240, 220], ['Sw2', 'S', 580, 220], ['PC1', 'P', 240, 60], ['PC3', 'P', 240, 385], ['PC2', 'P', 580, 60], ['PC4', 'P', 580, 385]],
          [['Sw1', 'e0/0', 'Sw2', 'e0/0'], ['Sw1', 'e0/1', 'Sw2', 'e0/1'], ['Sw1', 'e0/2', 'PC1', 'NIC'], ['Sw1', 'e0/3', 'PC3', 'NIC'], ['Sw2', 'e0/2', 'PC2', 'NIC'], ['Sw2', 'e0/3', 'PC4', 'NIC']]);
        ['Sw1', 'Sw2'].forEach(id => { vlans(S, id, { 10: 'VLAN0010', 30: 'VLAN0030' }); access(S, id, 'e0/2', 10); access(S, id, 'e0/3', 30); });
        pc(S, 'PC1', '10.2.2.10', '255.255.255.0'); pc(S, 'PC2', '10.2.2.20', '255.255.255.0');
        pc(S, 'PC3', '10.3.3.10', '255.255.255.0'); pc(S, 'PC4', '10.3.3.20', '255.255.255.0');
        return S;
      },
      tasks: [
        { t: `Task 1: Configure 802.1q trunks on Sw1 E0/0 and E0/1 that only permit VLANs ${al}.`, c: S => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, 'Sw1', p)) && allowedIs(ifx(S, 'Sw1', p), o.allowed)) },
        { t: `Task 1: Configure 802.1q trunks on Sw2 E0/0 and E0/1 that only permit VLANs ${al}.`, c: S => ['e0/0', 'e0/1'].every(p => isTrunk(ifx(S, 'Sw2', p)) && allowedIs(ifx(S, 'Sw2', p), o.allowed)) },
        { t: `Task 2: Using LACP, bundle Sw1 E0/0-1 into Port-channel ${o.group}. ${o.task3}`, c: S => bundled(S, 'Sw1', ['e0/0', 'e0/1'], o.group, o.modes[0]) },
        { t: `Task 2: Using LACP, bundle Sw2 E0/0-1 into Port-channel ${o.group}.`, c: S => bundled(S, 'Sw2', ['e0/0', 'e0/1'], o.group, o.modes[1]) },
        { t: `Verify: Po${o.group} is up, PC1 can ping PC2 and PC3 can ping PC4.`, c: S => bundleUp(S, 'Sw1', ['e0/0', 'e0/1']) && C.canPing(S, 'PC1', '10.2.2.20') && C.canPing(S, 'PC3', '10.3.3.20') },
      ],
      solution: {
        Sw1: ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk allowed vlan ' + o.allowed.join(','), `channel-group ${o.group} mode ${o.modes[0]}`, 'end', 'write memory'],
        Sw2: ['enable', 'configure terminal', 'interface range e0/0-1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk', 'switchport trunk allowed vlan ' + o.allowed.join(','), `channel-group ${o.group} mode ${o.modes[1]}`, 'end', 'write memory'],
      },
      verify: 'show etherchannel summary / show interfaces trunk',
      explain: o.explain,
    };
  }
  /* ---------- 음성 VLAN 랩 공통 (E0/1-3) ---------- */
  function voiceTasks(dv, dn, vv, vn) {
    const r = ['Sw1', 'Sw2'];
    return [
      { t: `Task 1: Configure Sw1 and Sw2 with VLAN ${dv} (${dn}) and VLAN ${vv} (${vn}).`, c: S => r.every(id => vlanNamed(S, id, dv, dn) && vlanNamed(S, id, vv, vn)) },
      { t: `Task 2: Sw1 E0/1-3 — access (data) VLAN ${dv}, voice VLAN ${vv}.`, c: S => ['e0/1', 'e0/2', 'e0/3'].every(p => isAccess(ifx(S, 'Sw1', p), dv) && hasVoice(ifx(S, 'Sw1', p), vv)) },
      { t: `Task 2: Sw2 E0/1-3 — access (data) VLAN ${dv}, voice VLAN ${vv}.`, c: S => ['e0/1', 'e0/2', 'e0/3'].every(p => isAccess(ifx(S, 'Sw2', p), dv) && hasVoice(ifx(S, 'Sw2', p), vv)) },
      { t: 'Task 3: Configure Sw1 and Sw2 for neighbor discovery using LLDP.', c: S => lldpPair(S, 'Sw1', 'Sw2') },
    ];
  }
  function voiceSolution(dv, dn, vv, vn, noCdp) {
    const cmds = ['enable', 'configure terminal', 'vlan ' + dv, 'name ' + dn, 'vlan ' + vv, 'name ' + vn, 'exit',
      'interface range e0/1-3', 'switchport mode access', 'switchport access vlan ' + dv, 'switchport voice vlan ' + vv];
    if (noCdp) cmds.push('interface e0/0', 'no cdp enable');
    cmds.push('exit', 'lldp run', 'end', 'write memory');
    return { Sw1: cmds, Sw2: cmds.slice() };
  }

  LABS.forEach((l, i) => { l.id = 'lab' + (i + 1); l.n = i + 1; });

  const API = { LABS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.CCNA_LABS = LABS;
})(typeof window !== 'undefined' ? window : globalThis);
