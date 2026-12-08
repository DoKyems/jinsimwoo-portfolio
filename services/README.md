# 연결 서비스

| 서비스 | 맡은 일 | 확인할 코드 |
| --- | --- | --- |
| 직원 앱 | 앱 요청을 지정한 원본으로 전달하고 다른 출처의 변경 요청을 차단 | [게이트웨이](gateways/operations/worker.mjs) · [테스트](gateways/operations/worker.test.mjs) |
| 정산 웹 | 정산 진입점과 정산용 자원에 대한 요청을 전달 | [게이트웨이](gateways/office/worker.mjs) · [테스트](gateways/office/worker.test.mjs) |
| 전자 메뉴판 | 메뉴판 요청을 전달하고 다른 출처의 변경 요청을 차단 | [게이트웨이](gateways/menu/worker.mjs) · [테스트](gateways/menu/worker.test.mjs) |
| 예약 작업 스케줄러 | 서버 타이머로 직원 앱의 인증된 `/api/tick`을 호출해 예정된 작업 처리 | [Durable Object](scheduler/worker.ts) · [로컬 설정](scheduler/wrangler.local.json) |

게이트웨이는 예시 원본 주소를 사용합니다. 스케줄러 로컬 설정에는 운영 트리거가 없습니다. 문자·푸시 발송 구현은 [직원 앱의 integrations](../apps/operations/integrations/)에 있으며, 공개본의 기본 설정에서는 외부로 발송하지 않습니다.

저장소 루트에서 게이트웨이의 요청·응답 규칙을 검사할 수 있습니다.

```sh
node --test "services/gateways/*/*.test.mjs"
```
