# 진심우 · 매장 운영 앱

고깃집에서 예약을 받고, 직원에게 테이블을 배정하고, 새벽에 끝난 근무를 정산하는 과정을 연결한 프로젝트입니다. 직원은 휴대폰에서, 매장에서는 예약 전용 태블릿과 정산 웹에서 같은 영업일의 기록을 확인합니다.

[화면과 기능](#화면과-기능) · [코드 지도](#코드-지도) · [로컬에서 실행](#로컬에서-실행) · [구현과 테스트](docs/architecture.md)

![진심우 직원 앱의 예약 현황, 시간별 배정표, 월간 근무 스케줄을 왼쪽부터 나란히 표시한 화면](docs/screenshots/crew-overview.png)

**직원 앱 화면 원본**　[예약 현황](docs/screenshots/reservations.png) · [시간별 배정표](docs/screenshots/assignments.png) · [근무 스케줄](docs/screenshots/schedule.png)

모든 화면은 공개본을 로컬에서 실행해 촬영했습니다. 이름, 예약, 근무 기록, 메뉴와 가격은 예시 데이터입니다.

## 화면과 기능

| 어디서 | 할 수 있는 일 |
| --- | --- |
| **iPhone 직원 앱** | Safari에서 홈 화면에 추가해 독립 창으로 실행합니다. 역할에 따라 본인 배정, 출퇴근, 전체 스케줄 또는 매장 관리 화면이 열립니다. [iPhone 구현](apps/operations/#iphone-홈-화면-웹앱) |
| **예약 데스크** | 룸 **4·3·2·1**, 홀 **7·8·9**를 매장 배치대로 봅니다. 날짜별 건수·인원을 확인하고 단골을 검색해 예약을 등록합니다. 단체가 테이블을 두 개 사용해도 예약 건수와 총인원은 한 번만 집계합니다. [예약 화면](apps/operations/features/reservations/) |
| **배정표** | 왼쪽은 직원, 위쪽은 교체 시각입니다. 칸을 눌러 테이블이나 대기를 지정합니다. 가장 최근에 도달한 시간표가 현재 배정이 되며, 지난 시간의 기록도 수정할 수 있습니다. [배정 규칙과 테스트](apps/operations/tests/assignments/) |
| **스케줄·출퇴근** | 월간 달력에서 날짜별 근무자를 등록합니다. 당일 예정자가 근무 명단에 뜨고, 실제 출근·퇴근은 별도로 기록합니다. **한국 시간 정오**를 영업일 경계로 사용해 새벽 퇴근을 전날 근무와 연결합니다. [근무 달력](apps/operations/features/calendar/) · [출퇴근](apps/operations/domain/attendance/) |
| **직원·고객 관리** | 직원 역할, 계정 상태, 당일 명단과 고객 기록을 관리합니다. 직원 개인정보 조회는 사장님 권한으로 제한합니다. [권한 규칙](apps/operations/domain/accounts/access.mjs) · [고객 화면](apps/operations/features/customers/) |
| **알림** | 예약 등록·변경과 예약일 기준 안내, 수동 재발송, 직원별 앱 푸시를 처리합니다. 테이블·내부 메모만 바뀐 수정은 고객 문자 재발송 대상에서 제외합니다. 공개본에서 실제 발송은 기본으로 꺼져 있습니다. [발송 구현](apps/operations/integrations/) |
| **매장 태블릿·Android** | 태블릿 역할은 예약을 조회하고 5분마다 연결을 다시 확인합니다. Android 설치형 앱은 같은 직원 앱에 기기 연락처·파일 선택을 연결합니다. [태블릿 연결](apps/operations/domain/platform/tablet-connection.mjs) · [Android 앱](apps/android/) |

### 근태 정산 웹

캡스 엑셀이나 ZIP을 열면 직원·영업일별로 앱의 출퇴근 기록과 대조합니다. 예를 들어 캡스에 출근 **18:00**, 퇴근 **#REF!**, 앱에 퇴근 **다음 날 00:10**이 있으면 두 출처를 조합합니다. 출근·퇴근 양쪽을 독립적으로 판단하며, 어느 쪽에도 값이 없는 칸은 담당자가 확인합니다. [정산 웹 실행 및 대조 기준](apps/operations/app/office/)

![근태 정산 웹에서 예제 직원의 엑셀을 연 화면. 가운데 일별 근태와 급여, 오른쪽 근무 스케줄이 보인다.](docs/screenshots/payroll.png)

### 전자 메뉴판

손님은 분류를 눌러 메뉴명, 가격, 단위, 설명과 사진을 봅니다. 매장에서는 데스크톱 편집 화면으로 메뉴 순서와 가격을 바꾸거나 표를 붙여넣습니다. 다른 기기가 먼저 저장하면 버전 충돌을 감지합니다. [메뉴판 실행 및 소스](apps/menu/)

<img src="docs/screenshots/menu.png" width="480" alt="한우 분류에서 네 가지 예제 메뉴의 이름, 설명, 단위와 가격을 열람하는 전자 메뉴판" />

## 코드 지도

| 경로 | 역할 |
| --- | --- |
| [apps/operations/app](apps/operations/app/) | iPhone PWA 진입점, API 라우트와 근태 정산 웹 |
| [apps/operations/features](apps/operations/features/) | 예약·배정·출퇴근·스케줄·직원·고객·설정 화면 |
| [apps/operations/domain](apps/operations/domain/) | 예약 집계, 영업일, 근무 원장, 역할 검사 등 업무 규칙 |
| [apps/operations/integrations](apps/operations/integrations/) | 예약 문자·일괄 문자·웹 푸시 발송 어댑터 |
| [apps/operations/tests](apps/operations/tests/) | 기능별 회귀 테스트 |
| [apps/menu](apps/menu/) | 전자 메뉴판, 편집기, 메뉴 저장소와 사진 API |
| [apps/android](apps/android/) | Android WebView와 네이티브 연락처 선택기 |
| [services](services/) | 직원 앱·정산 웹·메뉴 게이트웨이와 예약 작업 스케줄러 |

**기술 구성**　React · TypeScript · Vinext · Cloudflare Workers / D1 / R2 · ExcelJS · Android WebView

## 로컬에서 실행

| 프로젝트 | 준비물 | 실행 후 |
| --- | --- | --- |
| [직원 앱 설치](apps/operations/#로컬-실행) | Node.js 22.13 이상, pnpm | 직원 앱 `localhost:3000`, 같은 서버의 정산 웹 `/office` |
| [전자 메뉴판 설치](apps/menu/#로컬-실행) | Node.js 22.13 이상, npm | 메뉴판 `localhost:5176` |
| [Android 빌드](apps/android/#빌드) | JDK 17, Android SDK 36 | 로컬 디버그 APK 생성 |

공개본은 빈 로컬 데이터베이스에서 시작합니다. 운영 데이터, 개인 서류, API 키와 서명키는 포함하지 않습니다. [시스템 구조·검증 명령](docs/architecture.md) · [서드파티 라이선스](docs/third-party.md)
