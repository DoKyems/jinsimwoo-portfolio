# 진심우 · 매장 운영 프로젝트

<img src="apps/operations/public/logo.png" alt="진심우 로고" width="112" />

고깃집 한 곳에서 쓰는 직원 앱, 근태 정산 웹, 전자 메뉴판을 담았습니다. 수첩에 적던 테이블 배정과 출퇴근 기록을 한 흐름으로 연결하고, 손님용 메뉴판은 독립적으로 운영할 수 있게 구성했습니다.

| 프로젝트 | 무엇을 할 수 있나요? | 먼저 볼 곳 |
| --- | --- | --- |
| **직원 앱 · iPhone 홈 화면 웹앱(PWA)** | iPhone 홈 화면의 진심우 아이콘으로 앱을 열어 예약과 배정을 확인하고 출퇴근을 기록합니다. | [iPhone 구현](apps/operations/#iphone-홈-화면-웹앱) · [직원 앱 화면](apps/operations/app/crew-app.tsx) · [시간별 배정 로직](apps/operations/shared/manual-schedule.mjs) |
| **근태 정산 웹** | 캡스 엑셀과 앱 출퇴근을 대조하고, 자정을 넘긴 근무까지 정산합니다. | [정산 웹 소개](apps/operations/app/office/) · [엑셀 처리](apps/operations/shared/office-workbook.mjs) |
| **전자 메뉴판** | 손님은 메뉴와 사진을 보고, 매장에서는 데스크톱으로 가격과 구성을 편집합니다. | [메뉴판 소개](apps/menu/) · [편집 규칙](apps/menu/shared/menu.mjs) |
| **Android 앱** | 갤럭시에서 직원 앱을 설치형 WebView로 열고 휴대폰의 연락처 선택기를 이용합니다. | [Android 프로젝트](apps/android/) |

### 현장에서 생긴 세 가지 설계 문제

- **같은 예약이 두 테이블을 쓰는 경우**에는 예약 한 건에 여러 테이블을 연결합니다. 각 테이블에는 예약이 보이고 합계에는 한 번만 들어갑니다. [예약 모델](apps/operations/shared/reservation-tables.mjs)
- **마감이 다음 날 새벽인 경우**에는 한국 시간 정오를 영업일 경계로 씁니다. 급여 계산에서는 캡스에 정상 시각이 있으면 우선하고, 비어 있거나 오류인 항목만 앱 기록으로 보완합니다. [영업일 계산](apps/operations/shared/workday.mjs) · [대조 테스트](apps/operations/tests/caps-attendance.test.mjs)
- **여러 기기에서 메뉴를 동시에 편집하는 경우**에는 저장할 때 버전을 비교합니다. 먼저 저장한 편집을 뒤늦은 요청이 덮어쓰는 일을 막습니다. [저장소](apps/menu/lib/menu-store.ts) · [동시 편집 테스트](apps/menu/tests/menu-store.test.mjs)

### 실행하기

직원 앱과 정산 웹은 같은 로그인과 출퇴근 원장을 사용해 하나의 서버에서 실행합니다. 메뉴판은 별도 서버입니다. 각 프로젝트 소개에 설치 명령과 접속 경로가 있습니다. 로컬 데이터베이스는 빈 상태로 시작하며 문자·푸시 발송은 꺼져 있습니다.

**기술 구성**　React · TypeScript · Vinext · Cloudflare Workers/D1/R2 · ExcelJS · Android WebView

[디렉터리와 데이터 흐름](docs/architecture.md) · [서드파티 라이선스](docs/third-party.md)
