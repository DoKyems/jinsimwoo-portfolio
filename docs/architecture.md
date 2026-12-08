# 디렉터리와 데이터 흐름

```text
apps/
├── operations/
│   ├── app/          직원용 웹 앱과 서버 라우트
│   │   └── office/   근태 정산 웹
│   ├── shared/       예약·배정·출퇴근·급여 계산 규칙
│   ├── lib/          세션, 권한 검사, 데이터 접근
│   ├── drizzle/      SQL 마이그레이션
│   └── tests/        주요 업무 규칙의 회귀 테스트
├── menu/             독립적으로 실행하는 전자 메뉴판
└── android/          직원 앱용 Android WebView 클라이언트
```

### 출퇴근 한 건이 정산표에 들어가기까지

1. 직원 앱에서 출근·퇴근을 누르면 해당 직원의 근무 기록이 저장됩니다.
2. 정산 웹은 권한을 확인한 뒤 앱 원장을 읽습니다. 엑셀이나 ZIP을 열면 브라우저의 워커가 파일을 해석합니다.
3. 정산 화면에서 직원과 영업일을 기준으로 기록을 대조합니다. 캡스 칸에 정상 시각이 있으면 보존하고, 오류나 빈칸에는 대응하는 앱 기록을 사용합니다.

[출퇴근 원장](../apps/operations/shared/attendance-ledger.mjs) · [정산 접근 제어](../apps/operations/shared/office-access.mjs) · [파일 처리 워커](../apps/operations/app/office/office-worker.ts)

### 메뉴 수정이 다른 기기에 반영되기까지

메뉴 편집 화면이 마지막으로 읽은 버전을 저장 요청에 담습니다. 서버는 저장 버전을 비교하고 충돌이 없으면 새 버전을 기록합니다. 메뉴 정보는 D1, 사진 파일은 R2에서 관리합니다.

[메뉴 서버](../apps/menu/app/api/menu/route.ts) · [메뉴 저장소](../apps/menu/lib/menu-store.ts)
