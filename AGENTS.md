# AGENTS.md

컨플루언스 흉내 위키/협업툴 장난감 서비스. 파이썬(FastAPI+Jinja2), 도커 구동.

## 상태
- **구현 완료 + 브라우저 검증 118/118 PASS** (2026-12-14). `docker compose up -d` → <http://127.0.0.1:9088>.
- 컨플루언스 갭 1차: 슬래시(`/`), `@` 멘션, 인라인 코멘트(버블→마커→해결), 목차/펼침/패널/상태/파일 칩, 트리 DnD+필터+행 메뉴, 이동 모달(스페이스×상위), 복사, 이름 인라인, 히스토리 메모+복원 메모+버전 삭제(재번등), 페이지 정보 모달, 뷰 좌측 트리.
- 컨플루언스 갭 2차: **포커스 모드, 컬럼 레이아웃(2/3), 이미지 리사이즈 핸들(6방향+칩), 셀 병합/분할 컨텍스트 바, 코멘트 스레드(대답), 워치+벨 알림(배지/모두읽음), 페이지 단위 제한(보기/편집×역할/구성원, 트리·검색 필터)**.
- 컨플루언스 내비 정렬(3차): **톱바** `⧉토글/[키·로고·홈·스페이스 스위처·＋만들기·검색·벨·프로필` + **좌측 컨텍스트 사이드바** — 스페이스 안에서는 **스페이스 헤더(••=홈/구성원/워치)+페이지 트리 전체+단축키**, 밖에서는 대시보드/검색/최근/별(워치)/스페이스/관리. 콘텐츠는 풀폭(트리 패널 제거).
- 데모 계정: `admin/admin123`(전역관리자) · `editor/editor123`(편집자) · `viewer/viewer123`(구경꾼) + 검증 중 생성된 `testuser/test1234`. 시드는 **사용자 0명일 때만** 동작 (`app/seed.py`).
- git 저장소 있음 (main). 커밋 메시지는 한국어 관례.

## 실행/검증 명령
```powershell
powershell -ExecutionPolicy Bypass -File tools\fetch-tinymce.ps1  # 최초 1회: TinyMCE 6.8.6+ko_KR → app/static/tinymce (gitignore됨)
docker compose up -d --build   # 이미지는 requirements 바뀔 때만 재빌드
docker compose up -d           # 기동
docker compose logs web --tail 30
curl.exe -s http://127.0.0.1:9088/healthz
node verify.mjs                # 브라우저 전 과정 검증 → data/shots/*.png, PASS/FAIL
docker exec confluence-toy-db psql -U wiki -d wiki -c '\dt'
```
- **소스/정적은 마운트** (`./app:/app/app`) + `uvicorn --reload` → 코드/템플릿/CSS/JS 고치면 자동 반영, 재빌드 불필요. requirements.txt 바뀔 때만 `build`.
- 스키마 마이그레이션 도구 **없음** — `Base.metadata.create_all` (시작 시). 모델 바꿀 때 컨테이너 재생성 + 필요시 볼륨 삭제: `docker compose down && docker volume rm confluence-toy_pgdata`.
- `verify.mjs`는 설치된 Chrome을 `puppeteer-core`로 구동 (`CHROME_PATH` 오버라이드, 기본 `C:\Program Files\Google\Chrome\Application\chrome.exe`).
- 시드 리셋: 볼륨 지우고 재시작 (위 주석) 또는 `WIKI_SEED=0`.

## 격리 규칙 (사용자 강제)
- 다른 시스템의 **DB/fs 건드리지 말 것**, 현재 폴더 외 데이터 수정 금지.
- 도커: 컨테이너 `confluence-toy-{db,web}`, 네트워크 `confluence-toy_default`, 포트 `127.0.0.1:9032`(pg)/`127.0.0.1:9088`(web), 볼륨 `confluence-toy_pgdata`, 업로드는 `./data/uploads` 바운트.
- 호스트에 잡힌 포트(재사용 금지): 443, 8789, 8388, 8588, 8630, 8188, 8288, 8488, 8788, 28894 + 정지중: 6333-4, 11434-5, 3000, 8061.
- librechat의 MongoDB(내부전용)·고아볼륨 `librechat_pgdata2`는 손대지 말 것.
- Caddy(집 앞 프록시, `..\llm-home-server\config\Caddy\Caddyfile`)는 아직 미연결 — `/wiki` 경로 추가 여지만.

## 아키텍처 요점 (파일명만 보면 틀리는 것)
- **템플릿 환경은 `app/templating.py` 단일본** — 라우터마다 `Jinja2Templates()` 만들면 필터/글로블(`ago`·`hsize`·`autolink`·`mark`·`state_user`·`side_spaces`·`app_name`)이 빠져 500. 반드시 `from ..templating import templates`.
- **미들웨어 추가 순서**: `CsrfMiddleware` 먼저, `SessionMiddleware` 나중 → Session이 바깥. CSRF 토큰은 **매 요청** 세션에 생성(게트 hidden input이 그림). 세션 파라미터는 `same_site`(스네이크).
- **CSRF 미들웨어 바디 함정**: 폼을 읽으면 `receive`가 소진돼 라우트가 행(무한대기) → 바디 버퍼링 + `replay_receive` 필수 (`main.py` CsrfMiddleware).
- **미로그인 리다이렉트**: 의존성이 `RedirectResponse`를 *리턴*하면 FastAPI가 `-> User` 주석 때문에 단락 못 함 → `dependencies.NeedLogin` 예외 + `main.py` 핸들러 패턴.
- **본문 저장 파이프라인**: `sanitize_html`(bleach, CSSSanitizer) → `html_to_text`(검색/diff용 평문) → `PageVersion` 스냅샷(번호+1). 버전 `action`: create/update/restore.
- **TinyMCE = 6.8.6 + ko_KR (호스트 벤더링)**: `tools/fetch-tinymce.ps1`가 `app/static/tinymce/`로 내려받음(gitignore). **7.x/8.x는 textcolor/paste/textpattern/lineheight가 코어에 통합되고 langs가 빠짐** — 그래서 6.8.6 고정. npm tarball엔 언어팩이 아예 없음 → `ko_KR.js`는 별도 패키지 `tinymce-langs@1.0.0`에서. `language:'ko_KR'` + `language_url` 명시. `content_css=/static/css/editor.css`, `convert_urls:false`(상대경로 유지).
- **이미지 업로드**: 에디터 `images_upload_handler` → `POST /api/attachments/upload`(XHR, 헤더 `X-CSRF-Token` 또는 폼 `csrf`) → JSON `{location:/attachments/{id}/raw}`. `raw`는 image/pdf/text만 인라인.
- **권한**: 전역 `is_admin` >> 스페이스 `SpaceMember.role`(viewer<editor<admin). 스페이스 미구성원=403. 코멘트는 viewer도.
- **정렬**: `Page.rank` — 이동/신규는 형제 끝으로, ▲▼는 인접 스왑.
- **도움말 톤**: 힌트/빈 상태/플래시/확인(`data-confirm`) 문구 = 존댓말 "~요/세요" (예: "달아보세요.", "복원할까요?", "지울까요?") — 시드 데모 본문도 존댓말.
- **기동 스크립트**: 리눅스/macOS는 `./run.sh`(기동/`--logs`/`--down`/`--reset`), TinyMCE 벤더링은 `tools/fetch-tinymce.{ps1,sh}` — `.sh`는 `.gitattributes`로 LF 고정.
- **세션/플래시**: `request.session`, 플래시 `dependencies.flash/pop_flash`. 템플릿에서 `request.session.get('csrf')`로 hidden input.

## 환경
- Windows + PowerShell — `docker inspect --format`은 `{{...}}` 단일따옴표. **`.ps1`은 UTF-8 BOM 필요**(없으면 한글 주석으로 파싱 깨짐).
- curl 스모크 함정: 한글은 %인코딩으로, 출력은 `-o 파일`+`Get-Content -Raw -Encoding utf8`(stdout 캡처는 배열→`.Contains`가 행 일치로 오탐), 빈 `-w ""`는 다음 인자(URL)를 삼킴, 빈 파일 `-Raw`는 `$null`.
- 도커 빌드 시점만 네트워크 사용(레지스트리). 런타임은 완전 로컬.
- 시크릿: `.env`의 `SECRET_KEY` (gitignore됨, compose 기본값 폴백).
- 업로드 상한 20MB (`UPLOAD_MAX_MB`), 세션 7일.

## 네이밍 규칙 (2026-12-14 정리)

- **컨테이너/서비스/네트워크**: kebab — `confluence-toy-{db,web}` · 서비스 `db`/`web` · 네트워크 `confluence-toy_default`
- **볼륨**: 컴포즈 키 `pgdata` → 풀네임 `confluence-toy_pgdata` · 업로드는 바운드 `./data/uploads`
- **폴더/모듈/파일**: snake_case — `app/routers/`, `app/dependencies.py`, `app/text_utils.py`, `app/notifiers.py`, `app/templating.py`
- **클래스/모델**: PascalCase — `Page`, `PageVersion`, `PageAccess`, `PageWatch`, `SpaceWatch`, `Notification`, `InlineComment`, `SpaceMember`
- **테이블**: 복수 snake — `users spaces space_members pages page_versions comments labels attachments inline_comments page_access page_watches space_watches notifications`
- **컨스트레인/인덱스**: `uq_*` (uq_space_member, uq_page_version, uq_page_label, uq_page_watch, uq_space_watch) · `ix_*` · FK `{table}_{col}_fkey`
- **컬럼**: snake — `anchor_before/anchor_after/anchor_selected`, `storage_name`, `view_locked/edit_locked`, `summary`
- **환경변수**: 표준은 접두사 없이 `DATABASE_URL SECRET_KEY PORT UPLOAD_DIR UPLOAD_MAX_MB DATA_DIR` · 앱 특화만 `WIKI_*` (`WIKI_SEED WIKI_NAME WIKI_EMOJI`)
- **Python 함수/변수**: snake — `side_ctx` `viewable_filter` `page_access` `notify_page` · **JS 상수** UPPER (`CSRF_TOKEN` `BLANK_TABLE`) · **JS 지역** camel (`tableBar` `handleWrap` `activeIndex` `bubbleTimer`)
- **CSS 클래스/템플릿 변수**: kebab/snake — `sidebar-tree` `space-switcher` `space-menu` `inline-mark` `resize-handle` `tree-row` · 컨텍스트 `{% set nav %} {% set notif %} {% set me %}`
- **이름 바꾸기 함정**(치환 스크립트로 훑을 때): `u.`가 `menu.`/`state.` 중간을 노림 · 매크로 이름(`rowmenu`)은 대시 금지 · 지역변수 `sc.`·`sc ?`·`(sc)` 형태 누락 주의 · 헤더 키 `X-CSRF-Token` 중간 `CSRF` · `__tablename__` 문자열은 클래스 치환과 별개

## 검증 체크리스트 (바꿀 때 돌릴 것)
- 라우터/모델 수정 → `node verify.mjs` (118체크, 스크린샷 `data/shots/`)
- **에디터 헤드리스 함정**: 슬래시 오픈은 `ed.dispatch("KeyDown", {key:"/"...})`(preventDefault/isImmediatePropagationStopped 스텁 필수) + 쿼리는 `InputEvent("input",{data})` — 실제 타입은 프레임 포커스 퀴크로 새는 경우 다수. 표 바/존 클릭도 `evaluate(...click())` (quickbar 선택 툴바가 오버레이로 가림). 발행은 `form.requestSubmit()`.
- **표 존/바**: 호버는 `mousemove`(entry 1건은 BODY일 수 있음), 존은 호스트 오버레이 — 바 버튼 클릭 시 포커스가 호스트로 가므로 슬래시 재오픈 전 `ed.focus()+setRng` 필수.
- **드래프트 생성**: `GET /spaces/{key}/pages/new` = 에디터(폼 아님), `POST` 시 본문+라벨+`draft_ts`로 저장·`page_id` NULL 첨부 재연결 — 저장 전에는 페이지 행 없음.
- sanitize/템플릿 수정 → 시드 페이지 '표와 이미지'(/pages/2)의 표·색상·이미지가 뷰에서 살아있는지
- 시드 수정 → 볼륨 삭제 후 재시작으로 재현
- **verify.mjs 헤드리스 퀴크**: `page.type`은 키 입력이 새서 → `setVal`(입력 후 값 검증+세팅 폴백), `loginAs`는 값 evaluate-세팅. `clickNav`는 클릭 유실(플래시 페이드 레이아웃 시프트) 대비 재시도+`form.requestSubmit()` 폴백. 표 삽입은 대화상자/`insertTable` API가 아니라 **툴바 `테이블` → 계층메뉴(`.tox-collection__item`) → hover → `.tox-insert-table-picker` 그리드**(셀 `aria-label="N columns, M rows"`). 에디터 iframe은 `.tox-edit-area__iframe`, 한국어 확인은 `tinymce.get('body').translate('Bold')==='굵게'`.
- **슬래시 메뉴 한글**: keydown이 안 옴(insertText 경로) → 에디터 doc의 `input` 이벤트로 쿼리 캐치 + 들어간 글자 되돌리기. `ed.getDoc()`는 Init 이후에만 유효.
- **히스토리 복원 입력 셀렉터는 `input[name=comment]`** — 행의 첫 input이 csrf라 이름 없이 고르면 토큰을 덮어써서 403.
- **`/pages/{id}/move`는 라우트 하나만** — 모달(space_id+parent_id)과 구 parent-only 라우트가 겹치면 먼저 등록된 게 잡아당김.
- **버전 삭제**: `db.delete → flush → 재번등` 순서 (역순이면 unique 충돌 500).
- **editor.css는 `body`→`#tox` 셀렉터 + base.html 전역 링크** — 뷰(iframe 밖)의 표/콜아웃/목차 스타일 원천. 에디터 iframe body id는 `tox`.
- **트리 셀렉터**: details 행은 `li > details > summary .pt-title` — `li > summary`로 잡히지 않음.
- **에디터 오버레이(핸들/병합바/버블) 좌표계**: rect는 iframe 내부 좌표 → `fr(iframe rect) + r - cont` 로 환산, `position`은 인라인 박기(룰이 밀려도 안전), iframe `scroll` 시 다시 그리기. 마우스 드래그 리스너는 호스트+iframe 문서 양쪽(마우스가 iframe 위면 호스트가 못 받음).
- **TinyMCE 선택 API**: `rng.selectNode(cell)` → 컨테이너가 부모(TR)라 셀 체크가 깨짐 → `setStart(c,0)/setEnd(c,childCount)`; `setEnd(td, text.length+1)`은 자식 인덱스라 터짐 → 텍스트 노드 기준. 헤드리스 드래그 선택은 한 칸으로 수렴 → 검증은 API setRng.
- **코멘트 스레드**: 대답은 부모 `.comment`의 플렉스 형제 → `flex-wrap: wrap` + `.replies{flex-basis:100%}` 래퍼 (없으면 본문이 2char 세로로 눌림).
- **벨 팝업 '모두 읽음' 클릭**은 헤드리스에서 안 맞을 수 있어 `form.requestSubmit()` 폴백.
- **검증 문구 함정**: '권한 시연'은 스페이스 설명문에도 있음 → 트리 체크는 `.tree-panel` 텍스트로.
- **내비/트리 구조**: 트리는 **사이드바**(`base.html` + `templating._side_ctx`가 경로로 스페이스/현재페이지 판정) — 검증은 여전히 `.tree-panel`(사이드바 안) 셀렉터 사용. 접기 = `body.side-collapsed` + `[` 키. 스페이스 스위처/만들기/스페이스 헤더 모두 `.rowmenu` 패턴.
- **PageWatch/SpaceWatch에 `page`/`space` 관계 필수** — 사이드바 '별' 섹션이 `w.page`를 읽음.
- **page_edit 컨텍스트에 `role` 필수** — 삭제 버튼이 `{% if role %}`에 걸려 있음.
