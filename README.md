# 컨플루언스 스타일 위키 📚

컨플루언스(Confluence)와 비슷하게 생긴 **문서화·협업 장난감 서비스**.
파이썬(FastAPI + Jinja2) + 전용 PostgreSQL, 도커로 로컬 구동.

저장소: <https://github.com/seungkeolkim/confluence_style_wiki.git>

## 실행

### Windows (PowerShell)

```powershell
# 최초 1회 — 에디터(TinyMCE 6.8.6 + 한국어 팩)를 호스트로 내려받기
powershell -ExecutionPolicy Bypass -File tools\fetch-tinymce.ps1

# 기동 (소스/정적은 마운트 — 코드 고쳐도 재빌드 불필요, uvicorn이 자동 reload)
docker compose up -d --build   # requirements 바뀔 때만 --build
```

### Linux / macOS

```bash
./run.sh            # 기동: TinyMCE 없으면 자동 벤더링 → compose up → healthz 대기
./run.sh --logs     # 웹 로그 따라가기
./run.sh --down     # 정지
./run.sh --reset    # 정지 + DB 볼륨/업로드 삭제 (시드 재실행)
```

`run.sh` 안쪽 = `bash tools/fetch-tinymce.sh`(필요 시) + `docker compose up -d --build` + `/healthz` 대기.

- 웹: <http://127.0.0.1:9088> (localhost만 노출)
- DB: `postgres://wiki:wiki@127.0.0.1:9032/wiki` — 사용자/비밀번호/DB명 모두 `wiki`
- 기존 도커 자산(librechat MongoDB 등)과 **완전 격리**: 별도 포트 · 별도 볼륨 `confluence-toy_pgdata` · 첨부파일은 `./data/uploads` 바운트
- 시드: **사용자 0명일 때만** 데모 데이터 생성 (`WIKI_SEED=0`으로 끄기)
- 시드 리셋: `./run.sh --reset`(리눅스) 또는 `docker compose down && docker volume rm confluence-toy_pgdata && docker compose up -d`

### 환경 변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://wiki:wiki@127.0.0.1:9032/wiki` | 컨테이너 안에서는 `@db:5432` |
| `SECRET_KEY` | compose 폴백 | 세션 서명 (`.env`에 두며 gitignore) |
| `PORT` | `9088` | 웹 포트 |
| `UPLOAD_DIR` / `UPLOAD_MAX_MB` | `./data/uploads` / `20` | 첨부 저장 위치/상한(MB) |
| `DATA_DIR` | `./data` | 업로드/스크린샷 루트 |
| `WIKI_NAME` / `WIKI_EMOJI` | `위키` / `📚` | 브랜딩 |
| `WIKI_SEED` | `1` | `0`이면 시드 생략 |

표준 변수는 접두사 없이, 앱 특화만 `WIKI_*`.

### 데모 계정

| 아이디 | 비밀번호 | 권한 |
|---|---|---|
| `admin` | `admin123` | 전역 관리자 (모든 스페이스 + 사용자 관리) |
| `editor` | `editor123` | 박편집 — 스페이스 편집자 |
| `viewer` | `viewer123` | 최구경 — 구경꾼 |

## 내비게이션 (컨플루언스 구조)

- **톱바**: `⧉` 사이드바 토글(`[` 키) · 로고=홈 · `홈` · **스페이스 스위처**(아이콘+이름 ▾, 팝업=내 스페이스+새 스페이스) · `＋` 만들기(페이지/스페이스) · 검색 · 벨(알림) · 프로필
- **좌측 네비게이션(컨텍스트)**:
  - 스페이스 안: **스페이스 헤더**(아이콘+이름+▾ → 홈/구성원/워치) → `페이지` 섹션 = **스페이스 전체 페이지 트리**(필터·펼침/접기·＋·Content) → `단축키`(최근 수정)
  - 스페이스 밖: 대시보드 · 검색 · 최근 · 별(워치한 페이지) · 스페이스 목록 · 사용자 관리
- **트리 동작**: 현재 페이지 강조, 행 메뉴(하위/이름/이동/복사/링크/삭제), 드래그앤드롭 정렬, ▲▼
- **뷰 본문**: 브레크럼 → 타이틀(+🔒 배지) → byline(만든이/수정/버전) → 라벨 → [편집·＋하위·히스토리·워치·⋯] → 본문 → 인라인/첨부/코멘트

## 기능 (컨플루언스 흉내)

- **스페이스** — 팀/프로젝트 단위 공간, 아이콘/키/설명, 구성원·역할 관리 (구경꾼/편집자/관리자)
- **페이지 트리** — 뷰·스페이스 좌측 사이드바, 하위 페이지, 필터, 펼침/접기, 행 메뉴(하위/이름/이동/복사/링크/삭제), **드래그앤드롭(앞/뒤/안쪽)**, ▲▼ 정렬
- **에디터** — TinyMCE(한국어): 폰트·크기·색상, 표(버튼+컨텍스트 도구), 이미지(업로드/정렬/캡션/alt), 코드블록, 인용, 템플릿
  - **슬래시 메뉴 `/`** — 본문·제목1-3·불릿/번호/체크·인용·코드·표·이미지·파일추가·링크·이모지·날짜·펼침·목차·상태·정보/주의/팁 패널·멘션·템플릿·구분선
  - **`@` 멘션** · **인라인 코멘트** — 본문 글자 선택 → 💬 버블 → 코멘트 → 본문 마커 + 패널(해결/재오픈/삭제/본문으로)
  - **본문 블록** — 목차(저장 시 헤더 자동 생성), 펼침(Expand), 정보/주의/팁 패널, 상태 배지, 파일 칩
- **이동** — 모달(스페이스 × 상위 페이지) / 복사 / 이름 인라인 변경 / 트리 드래그
- **드래프트 생성** — `＋ 새 페이지` = 에디터 즉시 오픈(제목·상위·라벨은 에디터 행) — **저장하고 보기 전에는 어디에도 안 남음**, 취소하면 버림(작성 중 확인), 드래프트 중 업로드한 이미지는 저장 때 페이지로 연결
- **표 컨트롤** — 호버 `＋` 존(행 아래/열 오른쪽 추가), 셀 바(⇔ 컬럼 너비 동일 · ＋행 · ＋열 · 병합 · 분할 · 배경색), 셀 드래그 선택, 셀 안 펼침· 위젯
- **펼침/접기** — 슬래시 펼침(셀 안에도), 뷰·에디터의 `펼치기`/`접기` 버튼(전체 토글)
- **위젯** — 슬래시 `하위 페이지`(자식 목록), 목차, 상태 배지, 정보/주의/팁 패널
- **포커스 모드** — 에디터 전체화면(툴바·사이드바 숨김, ✕ 나가기·Esc)
- **컬럼 레이아웃** — 슬래시 `/2컬럼`·`/3컬럼` (뷰 나란히, 에디터는 점선 칸)
- **이미지 핸들** — 선택 시 6방향 리사이즈 + 크기 칩, 스크롤 따라붙음
- **표 셀 병합/분할** — 다중 선택 → 컨텍스트 바(병합 n칸/분할), 커스텀 rect 알고리즘
- **코멘트 스레드** — 대답(중첩 들여쓰기), 부모 삭제시 답 삭제
- **워치·알림** — 페이지/스페이스 워치 → 상단 벨(배지·목록·모두 읽음·클릭 시 읽음)
- **페이지 제한** — 보기/편집 잠금 + 역할/구성원 허용 모달, 트리·검색·목록 필터, 시드 '권한 시연'
- **버전 히스토리** — 저장마다 스냅샷 + **변경 메모 칩**, 줄 단위 **diff 비교**, **복원(메모 입력)**, **버전 삭제(뒤 번호 재번등)**, 읽기 전용 뷰
- **첨부파일** — 패널 업로드/다운로드(원본 이름), 에디터 이미지 업로드, 업로더·관리자만 삭제
- **코멘트** — 페이지 하단(자동 링크) + 인라인 코멘트
- **라벨** — 칩, 클릭하면 라벨 검색 · **검색** — 제목+본문 전문, 하이라이트, 스페이스/라벨 필터
- **뷰어** — 좌측 트리, 브레크럼, ⋯ 메뉴(링크 복사/페이지 정보/이동/복사/히스토리/삭제), 하위 페이지, 첨부, 코멘트
- **대시보드** — 내 스페이스 카드 + 최근 활동 피드 · **관리자** — 사용자 생성/이름/비밀번호/관리자 권한
- **도움말 톤** — 힌트/빈 상태/플래시/확인 문구 전부 존댓말("~요/세요"), 시드 데모 본문도 존댓말
- 세션 쿠키 로그인 + CSRF(전 POST), 본문/코멘트 새니타이즈(bleach)
- **경량 마이그레이션** — 기동 시 `_migrate_lite()`가 테이블/컬럼/컨스트레인/인덱스 이름 변경 + 컬럼 추가 (구 볼륨도 그대로 기동)

## 검증

```powershell
npm install            # 최초 1회 (puppeteer-core)
node verify.mjs        # 브라우저 전 과정 검증 — 스크린샷 data/shots/
# $env:CHROME_PATH="C:\Program Files\Google\Chrome\Application\chrome.exe"  # 오버라이드
```

`verify.mjs`가 118체크: 로그인→트리→에디터(슬래시/포커스/컬럼/핸들/병합분할/표/이미지)→저장→코멘트+스레드→라벨→첨부→히스토리(메모/diff/복원/버전삭제)→검색→새 스페이스→정렬→삭제→목차·펼침·패널→인라인 코멘트→이동 모달→트리 드래그→이름 변경→페이지 정보→제한 모달→권한(뷰어 트리 숨김·403/편집자/관리자)→벨(배지·모두읽음)→관리자→**드래프트 생성(저장 후 뷰·취소 무손실)·슬래시 실행(코드 블록/표)·표 ＋존·셀 바(배경색/너비)·하위 위젯·전체 펼침**→다운로드 헤더까지 확인하고 PASS/FAIL을 출력한다. 스크린샷 `data/shots/`.

## 구조

```
app/
  main.py            앱·미들웨어(세션/CSRF)·_migrate_lite·예외페이지
  config.py          환경 변수 (표준 무접두 + WIKI_*)
  db.py              엔진/세션
  templating.py      템플릿 환경 단일본 (필터/글로블)
  models.py          User/Space/SpaceMember/Page/PageVersion/Comment/Label/
                     Attachment/InlineComment/PageAccess/PageWatch/SpaceWatch/Notification
  dependencies.py    현재사용자/역할/플래시/트리 헬퍼
  security.py        pbkdf2 해시
  text_utils.py      sanitize/평문화/하이라이트/diff/포맷터
  notifiers.py       알림 생성 (벨/워치)
  seed.py            데모 데이터 (사용자 0명일 때만)
  routers/           auth · spaces · pages · attachments · search · admin
  templates/         base + 화면 (한국어, 존댓말)
  static/            wiki.css · editor.css · wiki.js · editor.js · tinymce/(fetch 스크립트)
tools/
  fetch-tinymce.ps1  TinyMCE 6.8.6 + ko_KR 호스트 벤더링 (Windows)
  fetch-tinymce.sh   동일 (Linux/macOS)
run.sh               기동/정지/리셋 (Linux/macOS)
compose.yaml         db(9032) + web(9088, 소스 마운트+reload)
Dockerfile           pip만 — 재빌드는 requirements 변경 시
verify.mjs           브라우저 검증 (puppeteer-core + Chrome, 105체크)
AGENTS.md            상태/함정/체크리스트
data/uploads/        첨부파일 (바운 마운트)
```
