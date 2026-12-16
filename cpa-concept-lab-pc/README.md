# CPA Concept Lab — PC 버전(웹)

안드로이드 앱(CPA Concept Lab)과 **같은 콘텐츠·같은 채점·같은 복습 규칙**으로 PC 브라우저에서 공부하는 웹앱입니다.
Google 계정으로 로그인하면 휴대폰 앱(1.2.0 이상)·다른 PC와 학습 기록이 자동으로 합쳐집니다.

- 화면: 홈(D-day·오늘의 학습·빠른 시작) · 과목/단원/개념(간단 요약·상세 학습·법령 조문·메모·북마크) · 문제 풀이(기본/심화, 빈칸·4지선다·매칭, 계산기, 단축키 1~9/Enter) · 오답노트(단원별 다시 풀기, 해결 처리) · 학습 통계 · 북마크·메모 · 초성 검색 · 설정(동기화, 시험일, 목표, 복습 주기, 테마, 글자 크기, 기록 삭제)
- 저장: 브라우저 IndexedDB. 로그인한 경우에만 Firebase(Firestore)에 동기화
- 기술: Vite + Preact + TypeScript, Firebase JS SDK(Auth·Firestore)

## 개발

```bash
npm install
npm run data        # 앱 콘텐츠(../cpa-concept-lab/app/src/main/assets/content) → public/data 생성
npm run dev         # http://localhost:5173
npm test            # 단위 테스트(채점·복습·동기화 형식·실제 콘텐츠 선택)
npm run build:site && npm run e2e     # 화면 스모크 E2E(Playwright)
npm run test:sync   # 동기화 E2E: Firebase 에뮬레이터 + 실제 보안 규칙 + 브라우저 2대
```

콘텐츠를 바꾸면 `npm run data` 후 `public/data/*.json` 도 함께 커밋합니다(Netlify 빌드는 앱 폴더 없이 `build:site` 만 실행).

## 배포(Netlify)

1. Netlify → Add new site → Import from Git → 이 저장소 선택
2. **Base directory**: `cpa-concept-lab-pc` (빌드 명령·게시 폴더는 `netlify.toml` 에 있음)
3. (선택) 환경 변수 `VITE_SUPPORT_SITE` = 안내 웹사이트 주소(예: `https://cpaconceptlab.netlify.app`) — 설정 화면에 개인정보처리방침·문의 링크 표시
4. 배포 후 생긴 주소(예: `xxx.netlify.app`)를 **Firebase 콘솔 → Authentication → 설정 → 승인된 도메인**에 추가(안 하면 Google 로그인 팝업이 `auth/unauthorized-domain` 오류)

## 동기화를 켜기 위한 Firebase 콘솔 작업(최초 1회)

1. Authentication → 로그인 방법 → **Google** 사용 설정(지원 이메일 선택)
2. Firestore 보안 규칙 배포: `cd ../cpa-concept-lab-web && npx firebase deploy --only firestore:rules`
   (`users/{uid}` 와 `users/{uid}/shards/*` 는 본인만 읽기·쓰기, 형식 검증 포함)
3. 요금제는 Spark(무료) 그대로 두면 됩니다. 한 사용자 기록은 조각 문서 최대 50개라 무료 한도 안에서 충분합니다.

동기화 형식·병합 규칙은 [`../cpa-concept-lab/docs/SYNC.md`](../cpa-concept-lab/docs/SYNC.md) 를 따릅니다(안드로이드 앱과 공통).

## 동기화 동작 요약

- 처음 로그인: 이 브라우저 기록을 올리고 계정 기록을 받아 합침
- 이후: 바뀐 기록만 2.5초 묶어서 전송, 다른 기기 변경은 실시간 수신
- 문항 기록·오답은 최신 풀이 우선, 개념 진도는 항목별 병합, 학습일은 기기별 합산, 설정은 최신값
- 같은 개념의 북마크·메모를 두 기기에서 거의 동시에 고치면 나중에 고친 쪽이 남습니다
- 학습 기록 전체 삭제(로그인 중) → 모든 기기에서 삭제
- 다른 계정으로 로그인 → 이 브라우저 기록을 비우고 새 계정 기록을 받음(이전 계정 기록은 그 계정에 남음)
- 클라우드 동기화 데이터 삭제 → 서버의 내 데이터 삭제 후 로그아웃

## 보안

- 클라이언트에는 Firebase 웹 공개 구성값만 있습니다(비밀키 아님). 서비스 계정 키·OAuth 클라이언트 시크릿은 넣지 않습니다.
- 데이터 보호는 Firebase Authentication + Firestore 보안 규칙으로 합니다.
- 에뮬레이터 전용 테스트 로그인(`signInForTest`)은 `VITE_FIREBASE_USE_EMULATORS=true` 빌드에서만 동작합니다.
