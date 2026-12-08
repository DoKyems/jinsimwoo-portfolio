# Android 설치형 앱

직원 앱을 Android WebView에 담은 클라이언트입니다. 한국어 연락처 선택과 파일 선택 같은 기기 동작을 웹 화면에 연결합니다. 사이트를 열 수 있는 호스트는 [AppLinks.java](app/src/main/java/kr/jinsimwoo/crew/AppLinks.java)에 지정합니다.

### 빌드

JDK 17과 Android SDK 36을 준비하고 이 폴더에서 실행합니다.

```sh
sh ./gradlew testDebugUnitTest assembleDebug
```

Windows에서는 `gradlew.bat testDebugUnitTest assembleDebug`를 사용하세요. APK는 `app/build/outputs/apk/debug/`에 생성됩니다.

기본 호스트는 예시 도메인 `crew.example.invalid`입니다. 실기기에서 웹 화면까지 확인하려면 본인이 관리하는 HTTPS 데모 주소로 `ORIGIN`과 `HOST`를 설정하고 허용 호스트 테스트도 함께 갱신하세요. 개인 서명키나 매장용 설치 파일은 이 프로젝트에 포함하지 않았습니다.
