# AGENTS.md

컨플루언스 흉내 위키/협업툴 장난감 서비스. 파이썬(FastAPI+Jinja2)+직접 제작 에디터, 도커 구동.
원격: `origin` → <https://github.com/seungkeolkim/confluence_style_wiki.git> (main, 커밋 메시지 한국어, 일감 끝나면 push).

## 상태
- **구현 완료 + 브라우저 검증 159/159 PASS** (2026-12-15). `docker compose up -d` → <http://127.0.0.1:9088>.
- 에디터 = **직접 제작**(contenteditable + HTML in/out, tinymce 호환 스킨) — `window.tinymce.get("body")` 심·`.tox-*` 클래스·`.tox-edit-area__iframe`=본문 div. 벤더링(`app/static/tinymce`)·`tools/fetch-tinymce.*` 폐기.
- 에디터 UX: **드래프트 생성**(＋새 페이지=에디터 즉시, 저장 전 무저장·취소·설정창 끌기/접기) · 슬래시 `/`(포맷+위젯) · `@` 멘션 · 인라인 코멘트 · **표 호버 ＋존/셀 바(너비동일·행·열·병합·분할·배경색)·셀 드래그** · **펼침/접기 전체 토글** · 위젯(하위 페이지·목차·패널·상태) · 트리 DnD·행 메뉴 · 히스토리 diff/복원/버전삭제 · 워치+벨 · 페이지 제한 · 포커스 모드·컬럼·핸들.
- 본문 위젯: **결정 패널/라벨 목록(결정보고서)/액션 항목** — 슬래시 `결정`·`라벨`·`액션 항목`, 뷰+에디터 본문 채움(`wiki.js`), 액션 체크는 DB(`ActionItem`) 영속.
- 작성 폭: **좁게(a4)/넓게/최대** 순환 버튼(뷰+편집) — 본문 클래스 `pw-*`+localStorage, 콘텐츠 중앙 정렬.
- 첨부: **관리 페이지** `/pages/{id}/attachments`(버전 배지·목록·삭제·다운로드·총 용량) — 용량 무제한(`UPLOAD_MAX_MB=0`), fs 구조화 `스페이스/페이지/파일`(드래프트 저장 시 재배치), 이미지 형식(폭%/정렬/캡션) = 에디터 이미지 바+뷰 채움.
- 링크: **카드/주소/글자** 표시 전환 — `a.wiki-link[data-style|data-label]` + `LinkStyle`(페이지+href) 저장, 링크 클릭 바(카드/주소/글자/열기), 외부 주소는 서버 1회 fetch 캐시(내부 페이지는 행에서).
- 샘플 스페이스: **GUIDE(사용법 5면)/SAMPLE(시연 4면)** — `Space.is_global`로 권한 상관 없이 전체 가시(`role_of` 비구성원=viewer, `_my_spaces` outerjoin+or, 목록은 global 우선). **신규 기능 개발 시 시드 샘플 페이지도 함께 업데이트** — 가이드/샘플이 사용법 문서이자 회귀 레퍼런스.
- 시각 톤 = **컨플루언스 클라우드**(공식 문서 스샷 `data/shots/ref-A..E` 기반): 표 헤더 음영 `#f4f5f7`+옅은 격자 · 코드 패널 `#f8f9fb`+인라인 칩 · 인용 수직선 · 펼침 카드형 · 콜아웃 물든 배경+아이콘 칩(정보 파랑/주의 호박/팁 초록) · 결정 회색 패널+초록 칩 · 상태 대문자 약형 · 슬래시 메뉴 300px 그룹 카드 · 툴바 흰 막대+1px 구분선 · 링크/위젯 화이트 카드 — 마크다운 느낌 제거가 목적.
- 내비: 톱바(`⧉`토글`[`·스위처·＋·검색·벨·프로필) + 좌측 컨텍스트 사이드바(스페이스 안=헤더+트리+단축키, 밖=대시보드/검색/최근/별/스페이스/관리).
- 데모 계정: `admin/admin123` · `editor/editor123` · `viewer/viewer123` (+검증 중 `testuser/test1234`). 시드 **사용자 0명일 때만** (`app/seed.py`).
- 도움말 톤 = 존댓말 "~요/세요"(힌트/빈 상태/플래시/`data-confirm`/시드 본문) — 새 문구도 동일 톤.

## 실행/검증 명령
```powershell
docker compose up -d --build   # requirements 바뀔 때만 재빌드
docker compose up -d           # 기동 (소스/정적 마운트 + uvicorn --reload)
node verify.mjs                # 브라우저 125체크 → data/shots/*.png, PASS/FAIL + exit code
docker compose logs web --tail 30
curl.exe -s http://127.0.0.1:9088/healthz
docker exec confluence-toy-db psql -U wiki -d wiki -c '\dt'
```
- 리눅스/macOS: `./run.sh`(기동) · `--logs` · `--down` · `--reset`(볼륨+업로드/임시 삭제→시드 재실행) — `.gitattributes`로 `.sh` LF 고정. `compose()` 래퍼 = `docker compose`→`docker-compose` 감지(플러그인 부재 시 `-d` 파싱 오류 방어, 둘 다 없으면 설치 안내).
- `verify.mjs` 환경변수: `WIKI_URL`(기본 9088) · `CHROME_PATH`(기본 `C:\Program Files\Google\Chrome\Application\chrome.exe`).
- **verify는 돌 때마다 `T####` 스페이스+페이지+드래프트를 추가** → 스위처 팝업이 넘쳐 링크가 스크롤 밖으로 밀림(클릭ability 유실) — 무거운 검증 전 `--reset` 권장, 팝업 링크는 `$eval(...click())`로.
- 스키마 도구 없음: `Base.metadata.create_all` + `main.py _migrate_lite()`(테이블/컬럼/컨스트레인/인덱스 이름 변경, 컬럼 추가, `attachments.page_id` drop not null) — 구 볼륨도 기동 시 자동 이관.

## 격리 규칙 (사용자 강제)
- 다른 시스템의 **DB/fs 건드리지 말 것**, 현재 폴더 외 데이터 수정 금지.
- 도커: 컨테이너 `confluence-toy-{db,web}`, 네트워크 `confluence-toy_default`, 포트 `127.0.0.1:9032`(pg)/`127.0.0.1:9088`(web), 볼륨 `confluence-toy_pgdata`, 업로드 `./data/uploads` 바운트.
- 호스트 잡힌 포트(재사용 금지): 443, 8789, 8388, 8588, 8630, 8188, 8288, 8488, 8788, 28894 + 정지중: 6333-4, 11434-5, 3000, 8061.
- librechat MongoDB(내부전용)·고아볼륨 `librechat_pgdata2` 불변. Caddy(`..\llm-home-server\config\Caddy\Caddyfile`) 미연결 — `/wiki` 경로 추가 여지만.

## 아키텍처 요점 (파일명만 보면 틀리는 것)
- **템플릿 환경 = `app/templating.py` 단일본** — 라우터마다 `Jinja2Templates()`면 필터/글로블(`ago`·`hsize`·`autolink`·`mark`·`state_user`·`side_spaces`·`app_name`) 빠져 500. `from ..templating import templates`만.
- **미들웨어 순서**: `CsrfMiddleware` 먼저, `SessionMiddleware` 나중. CSRF 토큰은 매 요청 세션 생성(게트 hidden이 그림). **CSRF 미들웨어가 폼 바디를 읽으면 `receive` 소진 → 버퍼링+`replay_receive` 필수**(행 무한대기).
- **미로그인 리다이렉트**: 의존성이 `RedirectResponse` 리턴이면 `-> User` 주석으로 단락 못 함 → `dependencies.NeedLogin` 예외 + `main.py` 핸들러.
- **본문 파이프라인**: `sanitize_html`(bleach+CSSSanitizer, `details/summary/div/span/figure`+`data-parent` 허용) → `html_to_text` → `PageVersion`(action create/update/restore). 편집 저장: `fill_toc(ensure_heading_ids(...))`.
- **드래프트 생성**: `GET /spaces/{key}/pages/new` = **에디터**(폼 아님, `page_edit.html` `{% if draft %}`: 설정창=`[data-draft-card]`, 핸들 `[data-drag-handle]` 끌기, 토글 `[data-draft-toggle]` 접기) → `POST`에 본문+라벨+`draft_ts` → 페이지 행+version1 생성, **`page_id` NULL 첨부 재연결**, 위젯 `data-parent="0"`을 새 id로 재기록. 저장 전에는 어디에도 안 남음.
- **첨부**: `POST /api/attachments/upload`는 `page_id=0`+`space_key`면 드래프트(Attachment.page_id NULL) — `raw`/`download`/`delete`와 대시보드 `_activity`가 page None 가드 필수. 위젯 `.wiki-children[data-parent]`는 `wiki.js`가 `GET /pages/{id}/children.json`(문서+에디터 iframe)으로 채움, 드래프트=플레이스홀더 문구.
- **첨부 관리**: `storage_name` = 상대경로 `스페이스/페이지/토큰` (드래프트 저장 시 `pages.py`가 fs 재배치+row 갱신) — 평면 구본도 조인으로 살아남. 무제한 = `UPLOAD_MAX_MB=0`(`_MAX_BYTES` 가드 스킵). 형식 = `Attachment.width/align/caption` + `GET /pages/{id}/img-styles.json` + `POST /attachments/{id}/style` — 에디터 이미지 바(클릭)·뷰/에디터 채움(`wiki.js fill_img_styles_in`). 관리 페이지 = `GET /pages/{id}/attachments`(버전 배지: 본문을 스캔해 최초 참조 버전). 업로드 리다이렉트 = **뷰 `#attachments`**(행 카운트는 뷰 패널 기준).
- **링크 표시**: `a.wiki-link[data-style=card|url|text][data-label]` — 방식 저장본 `LinkStyle(page_id, href)` + `GET /pages/{id}/link-styles.json` + `POST /pages/{id}/link-style`. 카드 정보 = `GET /api/widgets/link-card.json?url=`(내부 `/pages/N`은 행, 외부는 urllib 1회 fetch+캐시: title/meta desc/favicon). 링크 클릭 = 전환 바(`.linkbar` 카드/주소/글자/열기, preventDefault). 채움 호스트 셀렉터 = `.wiki-content[data-page] || .tox-editor-body[data-page]` — **트리 행에도 `data-page` 있으므로 `querySelector("[data-page]")` 금지**(사이드바가 먼저 나와 오입력).
- **에디터 = 직접 제작**(2026-12-15): `editor.js` `make_editor()`가 `tinymce.init` 대체 — wrapper `.tox-tinymce` + 툴바 `.tox-toolbar`(`.tox-tbtn`) + 본문 `div.tox-edit-area__iframe` id=`tox` contenteditable + 상태바 + 보조 `.tox-tinymce-aux`. 심 `window.tinymce.get("body")` + `translate/dom/selection` API + `initialized`로 verify 무수정 통과. 결정: TipTap 39.3k★ MIT·Lexical 24.1k★ MIT·Quill 47.4k★ 정체(2025-07)·CKEditor5 10.5k★ GPL 듀얼·Editor.js 블록 모델 → 본문 계약(`textarea#body` body_html 문자열 왕복 + sanitize/wrap_inline/toc 파이프라인)·표 rect 알고리즘·오버레이가 이미 에디터 비의존이라 직접 제작이 최적.
- **에디터 삽입 함정**(헤드리스 검증이 잡아줌): Chrome `insertText`는 **순백색 공백 노드+끝 커서를 다음 글자가 삼킴** → `insertContent` 텍스트는 nbsp로 splice하고 `getContent/save`가 `&nbsp;`→공백 역변환. 표는 셀(th/td) 안이면 `<div>` 감싸야 재파싱 포스터 페런팅(셀 유실) 방지, 표 크롬(tr/tbody/thead) 안 경계면 표 뒤로 재배치. 표 피커 셀은 **var 클로저 바인딩**(모두 마지막 셀 보던 버그) + `parts[2]`=행·`parts[0]`=열. 보조 패널=`place_aux`(트리거 버튼 아래) — 정적 흐름이면 화면 밖. 본문 `max-height:560+overflow` (검증 바깥쪽 클릭 방지).
- **이미지 업로드**: 붙여넣기/툴바 → 위 업로드 API(XHR `X-CSRF-Token`) → `{location:/attachments/{id}/raw}`. `raw`는 image/pdf/text만 인라인.
- **권한**: 전역 `is_admin` >> 스페이스 `SpaceMember.role`(viewer<editor<admin). 미구성원=403, 코멘트는 viewer도.
- **정렬**: `Page.rank` — 이동/신규=형제 끝, ▲▼=인접 스왑.
- **세션/플래시**: `request.session`, `dependencies.flash/pop_flash`, 템플릿 `request.session.get('csrf')`.
- **에디터 내부**(editor.js): 슬래시 `SLASH_FORMAT_ITEMS`(포맷+위젯) — 메뉴는 단문자/IME keydown에서 **유지**(input 이벤트가 쿼리 이음), 스페이스/`/`에 닫힘, 쿼리 글자는 "실제 삽입된 것일 때만" 역삭제. 메뉴 = 그룹 헤더(형식/미디어/위젯/템플릿)+스크롤(max-height) — 위젯까지 노출, 화살표는 필터 목록 기준. 표 존=`mousemove` 호버 오버레이(존/바/핸들 위로 가면 **유지** — 사라지면 클릭 불가), 셀 바=`render_table_bar`(셀 선택 시 항상: ⇔/＋행/＋열/병합/분할/스워치), 셀 드래그=앵커+`selection_from_rect`. 행/열 추가 = 열 지도 기준(위쪽 rowspan 덮음 스킵·colspan/너비/배경색 따라감·`<tr>`에 `<br>` 금지) 후 `equalize` — 정사각형 유지. 펼침 전체=`[data-expand]`(wiki.js가 호스트+본문). 설정창 끌기/접기=setup 끝 배선.
- **되돌리기**(editor.js): baseline 스택 — `push_undo_state()`가 "변화 이전"을 밀고(`html===baseline` 이면 무시), `undo_editor/redo_editor`가 본문을 되감음. 훅 = body input·insertContent·execCommand·표 연산·배경색. 키 = Ctrl+Z/Ctrl+Shift+Z/Ctrl+Y(본문 keydown), 툴바 ↺↻, `undoManager` API. 루트 캐럿 무반응 커맨드 = `exec_and_check` 폴백(인용/코드 샘플 = 블록 삽입, 본문 = 블록 삽입, 글꼴 = `apply_font_family`, 서식 지우기 = 본문 전체 스타일/강조 해제).
- **본문 위젯**: 계약 = `.wiki-widget[data-widget=labels][data-label|data-since|data-user|data-sort]`(라벨 목록) · `.wiki-decision`(결정 패널) · `.wiki-actions[data-page] > .wiki-action[data-key|data-done|data-user]`(액션) — sanitize가 `data-widget/label/since/user/sort/key/done/page` 허용. 엔드포인트: `GET /api/widgets/labels.json`(라벨 필터 나열) · `GET /pages/{id}/actions.json` · `POST /api/widgets/actions`(**get_db가 commit 안 함 → 핸들러 수동 commit**). 채움=`wiki.js fill_widgets_in`(뷰+에디터 본문+폴 900ms) — 칩(전체/7일/30일/정렬) 재페치. 슬래시 쿼리는 **스페이스에 닫힘** → 공백 있는 쿼리("라벨 목록")는 도중 사망, "라벨"로 친다.
- **작성 폭**: `[data-width-toggle]` 버튼이 좁게→넓게→최대 순환(`wiki.js`), 본문 클래스 `pw-narrow|pw-wide|pw-max` — base 인라인 스크립트가 페인트 전 반영(`wiki-width` localStorage). CSS: `.content > *`/`.space-main` 중앙(`margin auto`) + `body.pw-*`가 `.wiki-content` 폭 오버라이드(880/1040/none).
- **에디터 버튼 검증**: 툴바 33종·표 피커(툴바 테이블→`.tox-collection__item`→hover→`.tox-insert-table-picker`)·병합/분할/존/스워치까지 verify가 커버.
- **Confluence 레퍼런스**: 지원 문서 "Keyboard shortcuts and autocomplete"(테이블 단축키·셀 옵션·리사이즈 핸들) + features 페이지 — 앱 브라우저 탭으로 스크린샷 가능.

## 환경
- Windows + PowerShell: `docker inspect --format`은 `{{...}}` 단일따옴표. **`.ps1`은 UTF-8 BOM 필요**. PS 치환은 `[IO.File]::ReadAllText/WriteAllText`+`UTF8Encoding($false)`(Set-Content 기본 인코딩이 한글 깨짐).
- curl 스모크: 한글 %인코딩, 출력 `-o 파일`+`Get-Content -Raw -Encoding utf8`, 빈 `-w ""`는 다음 인자 삼킴.
- 도커 빌드 시점만 네트워크. 런타임 완전 로컬. 시크릿 `.env SECRET_KEY`(gitignore, compose 폴백). 업로드 무제한(`UPLOAD_MAX_MB=0`), 세션 7일.
- 환경변수: 표준 무접두 `DATABASE_URL SECRET_KEY PORT UPLOAD_DIR UPLOAD_MAX_MB DATA_DIR` + 앱 특화 `WIKI_*`(`WIKI_SEED WIKI_NAME WIKI_EMOJI`).

## 네이밍 규칙
- 컨테이너/서비스/네트워크 kebab · 볼륨 풀네임 `confluence-toy_pgdata` · 모듈/파일 snake · 클래스 Pascal · 테이블 복수 snake · 컨스트레인 `uq_*`/`ix_*`/`{table}_{col}_fkey` · 컬럼 snake · JS 상수 UPPER/함수·지역 snake_case(의미 토큰, 2026-12-15 완료) · CSS kebab · 템플릿 컨텍스트 `{% set nav/notif/me %}`.
- **치환 스크립트 함정**: `u.`가 `menu.`/`state.` 중간을 노림 · 매크로 이름에 대시 금지 · `sc.`·`sc ?`·`(sc)` 형태 누락 주의 · 헤더 키 `X-CSRF-Token` 중간 `CSRF` · `__tablename__`은 클래스 치환과 별개.
- **치환 규칙 함정**(1회용 스크래처는 검증 후 삭제): 세그먼트 단위 치환 — 문자열/정규식/템플릿 리터럴 경계에서 잘림 → `b`-측은 세그먼트 순수 코드만 타격 · 치환 패턴 `$$`는 `$`로 접힘(`page.$$$$eval(` 필요) · 점보/파이스트 string 내부 `{X}`도 코드화(라우트 `{aid}` 파라미터명 따라감) · protectProp(점·`:` 키 보호)/lookbehind(따옴표·점) 로 메서드·키 보존 · CRLF 파일은 `\n?`에 `\r?` 추가 · 단어 키가 메서드명(`goto/up/on/toggle/img/spaceKey/pos/sel...`)과 겹치면 protectProp.

## 검증 체크리스트 (바꿀 때 돌릴 것)
- 라우터/모델/에디터 수정 → `node verify.mjs` (159체크). sanitize/템플릿 수정 → 시드 '표와 이미지'(/pages/2) 표·색상·이미지 뷰 생존. 시드 수정 → 볼륨 삭제 재시작.
- **에디터 헤드리스 함정**(verify.mjs에 박힌 교훈):
  - 슬래시 오픈 = `editor.dispatch("KeyDown",{key:"/",preventDefault:…,isImmediatePropagationStopped:…,isPropagationStopped:…,isDefaultPrevented:…})` — 스텁 없으면 tinymce가 터짐. 쿼리 = `InputEvent("input",{data})`. 행 클릭·바·존·토글·발행 모두 `evaluate(...click())`/`requestSubmit()`(quickbar·포커스 유실 대비).
  - **프레임 클릭 직후 첫 실 마우스 move가 삼켜짐**(호스트/iframe 양쪽 무음) → 드래그 검증은 실 마우스 후 합성 마우스트리(mousedown+mousemove+mouseup) 폴백. **스페이스 키 press도 삼켜짐** → 글자는 `keyboard.type`, 스페이스는 `insertContent(" ")`/CDP insertText.
  - 표 존 호버 = `mousemove`(진입 1건은 BODY일 수 있음) → 셀 위 합성 mousemove로 보정. 바 버튼 클릭 시 포커스가 호스트로 → 슬래시 재오픈 전 `editor.focus()+setRng`.
  - `set_input_value`(입력+검증+세팅 폴백)/`login_as`(evaluate-세팅)/`click_and_wait_nav`(재시도+requestSubmit 폴백). 표 삽입 = 툴바 테이블→계층메뉴→hover→그리드. iframe=`.tox-edit-area__iframe`, 한국어=`tinymce.get('body').translate('Bold')==='굵게'`.
- **오버레이 좌표계**(핸들/바/버블/존): 본문 div 자식이라 rect=절대좌표 → `rect - 컨테이너 rect`(`frame_xy`), `position` 인라인, 본문 `scroll` 시 재그리기. 드래그 리스너는 호스트+본문 양쪽.
- **에디터 스킨 계약**(verify·css 의존 — 이름 유지): `.tox-edit-area__iframe`=본문 div(iframe 아님), `.tox-tbtn`=툴바 버튼, `.tox-collection__item`=메뉴/템플릿 항목, `.tox-insert-table-picker`=표 그리드(`role=button`+`aria-label="{c} columns, {r} rows"`), `.tox-tinymce-aux`=보조 패널(`place_aux`로 버튼 아래), 본문=`div#tox.tox-editor-body`(max-height 560 내부 스크롤). verify `editor_body_frame`=`frames().find(≠main) || page` 폴백.
- **TinyMCE 선택 API**: `rng.selectNode(cell)`는 컨테이너가 TR이라 깨짐 → `setStart(c,0)/setEnd(c,childCount)`; `setEnd(td,len+1)`은 자식 인덱스라 터짐 → 텍스트 노드 기준. 헤드리스 드래그 선택은 한 칸 수렴 → API setRng.
- **히스토리 복원 입력 = `input[name=comment]`**(첫 input이 csrf). **`/pages/{id}/move` 라우트 하나만**. **버전 삭제 = delete→flush→재번등**.
- **editor.css는 `body`→`#tox` + base 전역 링크**(뷰 스타일 원천). 트리 details 행 = `li > details > summary .tree-title`. 코멘트 스레드 = `flex-wrap`+`.replies{flex-basis:100%}`. 벨 '모두 읽음'·스위처 링크 = requestSubmit/$eval 폴백.
- **검증 문구 함정**: '권한 시연'은 스페이스 설명문에도 → 트리 체크는 `.tree-panel` 텍스트. 트리는 사이드바(`base.html`+`_side_ctx`), 접기=`body.side-collapsed`+`[`.
- **PageWatch/SpaceWatch에 `page`/`space` 관계 필수**(사이드바 '별'). **page_edit 컨텍스트에 `role` 필수**(삭제 버튼).
- **대시보드 `_activity`**: 드래프트 첨부(`page_id NULL`)가 `page.space_id`를 때림 → `attachment.page and`/`comment.page and` 가드 유지.
- **POST 커밋/상향 탐색**: `get_db`는 close만 → POST 핸들러 `session.commit()` 필수. `closest("[data-page]")`는 **자기 자신**(data-page="0")을 반환 → `parentElement` 루프로 상향(뷰 article=1, 에디터 본문=PAGE_ID 심음).
- **채움 레이스**: 시드 마크업의 `done` 클래스는 fill 전에 `waitForSelector`를 통과시킴 → 채움 후에만 붙는 클래스(`.wa-box.on`)로 대기.
- **삭제 클릭 레이스**: verify 환경에서 버튼 클릭+confirm 경로의 submit이 유실됨(프로브는 통과) → 삭제 체크는 `form.submit()` 우회(이벤트 리스너 스킵). 업로드/삭제 후 카운트는 리다이렉트 목표(뷰 `#attachments`)에서.
- **본문 호스트 셀렉터**: 채움계(위젯/이미지/링크)는 `.wiki-content[data-page]`(뷰) 또는 `.tox-editor-body[data-page]`(에디터)만 — 트리 행 `data-page`가 문서 앞에서 이김.
- **23.9 에디터 점검**(버튼 스윕/셀렉트/이미지 선택기/존/형상/되돌리기): 콤보(`down("Control")+press("z")`)는 포커스 유실 시 무반응 → `press_combo`가 먼저 `body.focus()` + 실패 시 `KeyboardEvent("keydown",{ctrlKey})` 디스패치 폴백. 프롬프트 버튼(미디어/링크)은 `window.prompt` 동기 스텁으로 측정. 이미지 선택기 = 버튼→인풋→실 마우스 재시도 체인. 존 클릭 = 실 마우스 후 합성 폴백. 되돌리기는 위치(`가나`/`<b>다</b>` 인덱스)로 판정.
- **시드 샘플 스페이스**: 신규 기능(위젯/버튼/단축키/링크) 추가 → 시드 본문(`_GUIDE_*`/`_SAMPLE_*`) + 23.9/23.95 체크와 함께 갱신. 글로벌 가시 = `is_global`(모델+`_migrate_lite` 컬럼 추가+`role_of`+`_my_spaces`) — 시드 수정은 볼륨 리셋으로만 반영.
- **톤 레퍼런스**: 컨플루언스 공식 문서 스샷 `data/shots/ref-A..E`(슬래시/툴바/엘리먼트/표) — 스타일 변경 전 이를 읽고, 변경 후 23.96 계산 스타일 체크(헤더 음영/코드 패널/인용선/펼침 선/슬래시 그룹/툴바 선/콜아웃 칩/상태 약자)로 회수. 콜아웃 아이콘 = `.callout-ico` 칩(마크업은 `insert_callout`).

## TODO (개발 후 지울 메모)

(비움 — 새 일감만 적어요. 위젯→폭→첨부→링크까지 2026-12-15 종료.)

