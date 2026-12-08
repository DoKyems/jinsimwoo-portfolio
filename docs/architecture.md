# 구조와 검증

## 코드가 나뉘는 기준

| 프로젝트 | 화면 | 업무 규칙과 데이터 | 검증 |
| --- | --- | --- | --- |
| 직원 앱 · iPhone PWA | [화면](../apps/operations/features/) · [라우트](../apps/operations/app/) | [도메인](../apps/operations/domain/) · [인증·저장](../apps/operations/lib/) · [DB 마이그레이션](../apps/operations/drizzle/) | [기능별 테스트](../apps/operations/tests/) |
| 근태 정산 웹 | [정산 작업 공간](../apps/operations/app/office/) | [정산 모델·워크북](../apps/operations/domain/office/) · [근무 시간](../apps/operations/domain/attendance/payroll-attendance.mjs) | [캡스 대조](../apps/operations/tests/attendance/caps-attendance.test.mjs) |
| 전자 메뉴판 | [손님용](../apps/menu/features/catalog/) · [편집기](../apps/menu/features/editor/) | [메뉴 규칙](../apps/menu/shared/) · [메뉴 저장소](../apps/menu/lib/menu-store.ts) | [테스트](../apps/menu/tests/) |
| Android | [앱 모듈](../apps/android/app/) | WebView가 직원 앱을 표시하고 플랫폼 연락처·파일 선택을 연결 | [빌드와 검증](../apps/android/) |
| 서버 연결 | [게이트웨이](../services/gateways/) | [스케줄러](../services/scheduler/) · [문자·푸시](../apps/operations/integrations/) | [서비스별 확인 방법](../services/) |

## 현장 상황을 처리하는 방법

**단체 예약.** 한 예약에 테이블 목록을 저장하고 각 테이블에 같은 예약을 표시합니다. 월간 건수와 총인원은 예약 단위로 집계합니다. 날짜·시간·인원·이름·전화번호의 변경과 테이블 변경을 구분해 고객 안내의 중복을 줄입니다. [예약 모델](../apps/operations/domain/reservations/) · [수정·발송 테스트](../apps/operations/tests/reservations/reservation-messages-and-tables.test.mjs)

**직원별 화면.** 직원과 신입은 본인 배정을, 관리 권한이 있는 직원은 전체 배정표를 봅니다. 태블릿 계정은 예약 조회에 사용합니다. 서버가 응답을 만들 때도 역할을 검사합니다. [계정 권한](../apps/operations/domain/accounts/access.mjs) · [직원용 조회](../apps/operations/domain/assignments/personal-view.mjs) · [응답 범위 테스트](../apps/operations/tests/storage/)

**새벽 마감.** 출퇴근 기록과 근무 일정을 영업일 기준으로 연결합니다. 정산 웹은 워커에서 파일을 해석하고 캡스의 정상 값을 우선해 출퇴근을 칸별로 대조합니다. [근무 원장](../apps/operations/domain/attendance/attendance-ledger.mjs) · [파일 처리 워커](../apps/operations/app/office/office-worker.ts) · [정산 예외 테스트](../apps/operations/tests/attendance/)

**여러 기기에서 메뉴 수정.** 메뉴 서버는 편집을 시작할 때의 버전과 저장 시점의 버전을 비교합니다. 메뉴 정보는 D1에, 사진은 R2에 저장합니다. [메뉴 API](../apps/menu/app/api/menu/route.ts) · [동시 편집 테스트](../apps/menu/tests/menu-store.test.mjs)

## 로컬 검증

각 앱의 설치 절차를 마친 뒤 실행합니다.

```sh
# apps/operations
pnpm test
pnpm exec tsc --noEmit

# apps/menu
npm test
npx --no-install tsc --noEmit

# 저장소 루트
node --test "services/gateways/*/*.test.mjs"
```

Android의 단위 테스트와 디버그 빌드는 [Android 안내](../apps/android/)에 있습니다. 프로젝트별 실행 화면은 [README의 화면 모음](../README.md#화면과-기능)에서 볼 수 있습니다.
