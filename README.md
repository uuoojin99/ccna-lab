# CCNA LAB Simulator

CCNA 200-301 모의고사의 **LAB 실습 22문제**를 브라우저에서 직접 풀어 보는 Cisco IOS 시뮬레이터입니다.
설치나 인터넷 없이 `index.html` 을 더블클릭하면 바로 열립니다.

## 구성
- **문제(Task)는 영어**, **해설은 한국어**로 되어 있습니다.
- 밝은 화면에 패킷트레이서와 비슷한 라우터(원통형)·스위치(박스형)·PC·IP 전화기 아이콘을 썼습니다.
- 장비를 클릭하면 아래에 CLI가 열리고, 입력한 설정에 따라 링크 표시등·EtherChannel(Po) 표시·과제 체크가 실시간으로 바뀝니다.
- 패널의 **해설**에는 풀이 핵심과 확인 명령이, **정답 명령**에는 장비별 명령과 "이 장비에 입력" 버튼이 있습니다.
- 진행 상태는 브라우저에 자동 저장됩니다. 처음부터 다시 하려면 "↺ 초기화"를 두 번 누르세요.

## 22문제 주제
| LAB | 주제 |
|---|---|
| 1, 8, 22 | Trunk allowed/native VLAN, LACP EtherChannel |
| 2, 15, 16 | OSPF 프로세스, Router ID, network/인터페이스 방식, DR 선출 |
| 3, 12, 18, 20 | Data/Voice VLAN, LLDP, CDP |
| 4, 5, 10, 13, 14, 21 | IPv4 / IPv6 주소 계산 |
| 6, 9, 11 | Access VLAN, LLDP·CDP 제한, Voice VLAN |
| 7, 17, 19 | Trunk + LACP Port-channel, PC 간 ping 확인 |

## 원본 정답과 다르게 처리한 부분
원본 정답 중 토폴로지·문제와 맞지 않는 곳은 아래처럼 고쳐서 채점하며, 각 LAB 해설에도 적어 두었습니다.
- LAB 4, 10: 링크가 E0/1이므로 E0/1에 설정 (원본은 E0/0)
- LAB 8: SW-1 E0/2를 trunk로 바꾸는 명령 추가
- LAB 12: VLAN 177 이름은 `Voice_VLAN` (원본 오타 `Voice_LAN`)
- LAB 13: IPv6 첫 사용 가능 주소는 `::1` (원본 `::`)
- LAB 14: /122 마지막 주소는 `::3F` (원본 `::30`)
- LAB 17: 허용 VLAN은 `99,110` (원본은 110만)
- IPv6 "마지막 사용 가능 주소"는 브로드캐스트가 없으므로 서브넷의 마지막 주소로 채점

## 참고
- 이 스위치는 실습 장비(IOL)처럼 `switchport trunk encapsulation dot1q` 를 먼저 입력해야 `switchport mode trunk` 가 받아들여집니다.
- `Tab` 자동완성, `?` 도움말, 명령 약어(`conf t`, `int e0/0`, `sh ip int br` 등)를 지원합니다.

## 파일
- `index.html` 화면
- `css/style.css` 스타일
- `js/engine.js` IOS 명령·네트워크 동작 엔진
- `js/labs.js` LAB 22문제 (문제·채점·정답·해설)
- `js/app.js` 화면 동작
