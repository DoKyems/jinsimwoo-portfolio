# 전자 메뉴판

손님용 열람 화면과 매장용 편집 화면을 같은 메뉴 데이터로 구성했습니다. 데스크톱에서는 분류·메뉴·가격·사진을 수정하고 표 형태의 여러 항목을 붙여넣을 수 있습니다. 모바일에서는 열람에 집중합니다.

### 로컬 실행

Node.js 22.13 이상과 npm을 사용합니다. 이 폴더에서 실행하세요.

```sh
npm ci
npm run db:local
npm run dev
```

[로컬 메뉴판](http://localhost:5176/)을 엽니다. 가격표와 사진은 데모에서 직접 추가할 수 있습니다. `npm test`로 메뉴 입력, 동시 수정, 오프라인 응답을 검사합니다.

### 코드 탐색

- [열람 화면](features/catalog/menu-app.tsx) · [편집 화면](features/editor/menu-editor.tsx)
- [메뉴 데이터 규칙](shared/menu.mjs) · [저장 버전 비교](lib/menu-store.ts)
- [사진 업로드·조회](app/api/photos/) · [오프라인 처리](public/sw.js)

데스크톱 편집 판별은 화면과 조작 방식에 맞춘 기능입니다. 제공된 서버는 로컬 호스트에 바인딩합니다.
