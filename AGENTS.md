# AGENTS.md

컨플루언스 흉내 위키/협업툴 장난감 서비스. 파이썬(FastAPI+Jinja2)+TinyMCE, 도커 구동.
원격: `origin` → <https://github.com/seungkeolkim/confluence_style_wiki.git> (main, 커밋 메시지 한국어, 일감 끝나면 push).

## 상태
- **구현 완료 + 브라우저 검증 125/125 PASS** (2026-12-14). `docker compose up -d` → <http://127.0.0.1:9088>.
- 에디터 UX: **드래프트 생성**(＋새 페이지=에디터 즉시, 저장 전 무저장·취소·설정창 끌기/접기) · 슬래시 `/`(포맷+위젯) · `@` 멘션 · 인라인 코멘트 · **표 호버 ＋존/셀 바(너비동일·행·열·병합·분할·배경색)·셀 드래그** · **펼침/접기 전체 토글** · 위젯(하위 페이지·목차·패널·상태) · 트리 DnD·행 메뉴 · 히스토리 diff/복원/버전삭제 · 워치+벨 · 페이지 제한 · 포커스 모드·컬럼·핸들.
- 내비: 톱바(`⧉`토글`[`·스위처·＋·검색·벨·프로필) + 좌측 컨텍스트 사이드바(스페이스 안=헤더+트리+단축키, 밖=대시보드/검색/최근/별/스페이스/관리).
- 데모 계정: `admin/admin123` · `editor/editor123` · `viewer/viewer123` (+검증 중 `testuser/test1234`). 시드 **사용자 0명일 때만** (`app/seed.py`).
- 도움말 톤 = 존댓말 "~요/세요"(힌트/빈 상태/플래시/`data-confirm`/시드 본문) — 새 문구도 동일 톤.

## 실행/검증 명령
```powershell
powershell -ExecutionPolicy Bypass -File tools\fetch-tinymce.ps1  # 최초 1회: TinyMCE 6.8.6+ko_KR → app/static/tinymce (gitignore)
docker compose up -d --build   # requirements 바뀔 때만 재빌드
docker compose up -d           # 기동 (소스/정적 마운트 + uvicorn --reload)
node verify.mjs                # 브라우저 125체크 → data/shots/*.png, PASS/FAIL + exit code
docker compose logs web --tail 30
curl.exe -s http://127.0.0.1:9088/healthz
docker exec confluence-toy-db psql -U wiki -d wiki -c '\dt'
```
- 리눅스/macOS: `./run.sh`(기동) · `--logs` · `--down` · `--reset`(볼륨+업로드 삭제→시드 재실행) — `tools/fetch-tinymce.sh` 동반, `.gitattributes`로 `.sh` LF 고정.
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
- **TinyMCE 6.8.6 고정**: 7/8은 textcolor·paste·textpattern·lineheight가 코어 통합+langs 빠짐. `ko_KR.js`는 `tinymce-langs@1.0.0` 별도. `language_url` 명시, `content_css=/static/css/editor.css`, `convert_urls:false`.
- **이미지 업로드**: `images_upload_handler` → 위 업로드 API(XHR `X-CSRF-Token`) → `{location:/attachments/{id}/raw}`. `raw`는 image/pdf/text만 인라인.
- **권한**: 전역 `is_admin` >> 스페이스 `SpaceMember.role`(viewer<editor<admin). 미구성원=403, 코멘트는 viewer도.
- **정렬**: `Page.rank` — 이동/신규=형제 끝, ▲▼=인접 스왑.
- **세션/플래시**: `request.session`, `dependencies.flash/pop_flash`, 템플릿 `request.session.get('csrf')`.
- **에디터 내부**(editor.js): 슬래시 `ITEMS`(포맷+위젯) — 메뉴는 단문자/IME keydown에서 **유지**(input 이벤트가 쿼리 이음), 스페이스/`/`에 닫힘, 쿼리 글자는 "실제 삽입된 것일 때만" 역삭제. 표 존=`mousemove` 호버 오버레이, 셀 바=`renderBar`(셀 선택 시 항상: ⇔/＋행/＋열/병합/분할/스워치), 셀 드래그=앵커+`selFromRect`. 펼침 전체=`[data-expand]`(wiki.js가 호스트+iframe). 설정창 끌기/접기=setup 끝 배선.
- **에디터 버튼 검증**: 툴바 33종·표 피커(툴바 테이블→`.tox-collection__item`→hover→`.tox-insert-table-picker`)·병합/분할/존/스워치까지 verify가 커버.
- **Confluence 레퍼런스**: 지원 문서 "Keyboard shortcuts and autocomplete"(테이블 단축키·셀 옵션·리사이즈 핸들) + features 페이지 — 앱 브라우저 탭으로 스크린샷 가능.

## 환경
- Windows + PowerShell: `docker inspect --format`은 `{{...}}` 단일따옴표. **`.ps1`은 UTF-8 BOM 필요**. PS 치환은 `[IO.File]::ReadAllText/WriteAllText`+`UTF8Encoding($false)`(Set-Content 기본 인코딩이 한글 깨짐).
- curl 스모크: 한글 %인코딩, 출력 `-o 파일`+`Get-Content -Raw -Encoding utf8`, 빈 `-w ""`는 다음 인자 삼킴.
- 도커 빌드 시점만 네트워크. 런타임 완전 로컬. 시크릿 `.env SECRET_KEY`(gitignore, compose 폴백). 업로드 20MB, 세션 7일.
- 환경변수: 표준 무접두 `DATABASE_URL SECRET_KEY PORT UPLOAD_DIR UPLOAD_MAX_MB DATA_DIR` + 앱 특화 `WIKI_*`(`WIKI_SEED WIKI_NAME WIKI_EMOJI`).

## 네이밍 규칙
- 컨테이너/서비스/네트워크 kebab · 볼륨 풀네임 `confluence-toy_pgdata` · 모듈/파일 snake · 클래스 Pascal · 테이블 복수 snake · 컨스트레인 `uq_*`/`ix_*`/`{table}_{col}_fkey` · 컬럼 snake · JS 상수 UPPER/지역 camel(**TODO①**: JS 함수/지역도 snake+의미 토큰으로 통일) · CSS kebab · 템플릿 컨텍스트 `{% set nav/notif/me %}`.
- **치환 스크립트 함정**: `u.`가 `menu.`/`state.` 중간을 노림 · 매크로 이름에 대시 금지 · `sc.`·`sc ?`·`(sc)` 형태 누락 주의 · 헤더 키 `X-CSRF-Token` 중간 `CSRF` · `__tablename__`은 클래스 치환과 별개.

## 검증 체크리스트 (바꿀 때 돌릴 것)
- 라우터/모델/에디터 수정 → `node verify.mjs` (125체크). sanitize/템플릿 수정 → 시드 '표와 이미지'(/pages/2) 표·색상·이미지 뷰 생존. 시드 수정 → 볼륨 삭제 재시작.
- **에디터 헤드리스 함정**(verify.mjs에 박힌 교훈):
  - 슬래시 오픈 = `ed.dispatch("KeyDown",{key:"/",preventDefault:…,isImmediatePropagationStopped:…,isPropagationStopped:…,isDefaultPrevented:…})` — 스텁 없으면 tinymce가 터짐. 쿼리 = `InputEvent("input",{data})`. 행 클릭·바·존·토글·발행 모두 `evaluate(...click())`/`requestSubmit()`(quickbar·포커스 유실 대비).
  - **프레임 클릭 직후 첫 실 마우스 move가 삼켜짐**(호스트/iframe 양쪽 무음) → 드래그 검증은 실 마우스 후 합성 마우스트리(mousedown+mousemove+mouseup) 폴백. **스페이스 키 press도 삼켜짐** → 글자는 `keyboard.type`, 스페이스는 `insertContent(" ")`/CDP insertText.
  - 표 존 호버 = `mousemove`(진입 1건은 BODY일 수 있음) → 셀 위 합성 mousemove로 보정. 바 버튼 클릭 시 포커스가 호스트로 → 슬래시 재오픈 전 `ed.focus()+setRng`.
  - `setVal`(입력+검증+세팅 폴백)/`loginAs`(evaluate-세팅)/`clickNav`(재시도+requestSubmit 폴백). 표 삽입 = 툴바 테이블→계층메뉴→hover→그리드. iframe=`.tox-edit-area__iframe`, 한국어=`tinymce.get('body').translate('Bold')==='굵게'`.
- **오버레이 좌표계**(핸들/바/버블/존): rect는 iframe 내부 좌표 → `fr(iframe rect)+r-cont`, `position` 인라인, iframe `scroll` 시 재그리기. 드래그 리스너는 호스트+iframe 양쪽.
- **TinyMCE 선택 API**: `rng.selectNode(cell)`는 컨테이너가 TR이라 깨짐 → `setStart(c,0)/setEnd(c,childCount)`; `setEnd(td,len+1)`은 자식 인덱스라 터짐 → 텍스트 노드 기준. 헤드리스 드래그 선택은 한 칸 수렴 → API setRng.
- **히스토리 복원 입력 = `input[name=comment]`**(첫 input이 csrf). **`/pages/{id}/move` 라우트 하나만**. **버전 삭제 = delete→flush→재번등**.
- **editor.css는 `body`→`#tox` + base 전역 링크**(뷰 스타일 원천). 트리 details 행 = `li > details > summary .tree-title`. 코멘트 스레드 = `flex-wrap`+`.replies{flex-basis:100%}`. 벨 '모두 읽음'·스위처 링크 = requestSubmit/$eval 폴백.
- **검증 문구 함정**: '권한 시연'은 스페이스 설명문에도 → 트리 체크는 `.tree-panel` 텍스트. 트리는 사이드바(`base.html`+`_side_ctx`), 접기=`body.side-collapsed`+`[`.
- **PageWatch/SpaceWatch에 `page`/`space` 관계 필수**(사이드바 '별'). **page_edit 컨텍스트에 `role` 필수**(삭제 버튼).
- **대시보드 `_activity`**: 드래프트 첨부(`page_id NULL`)가 `a.page.space_id`를 때림 → `a.page and`/`c.page and` 가드 유지.

## TODO (개발 후 지울 메모)

1. **변수/함수/클래스/상수 이름 재정비 (PEP8 케이스 + 의미 토큰)** — 한 글자·약자 금지, 길어져도 읽히는 이름.
   - 케이스: 변수·함수 = `snake_case`, 클래스 = `PascalCase`, 상수 = `CAPITAL_SNAKE_CASE` — **JS/Python 공통**(JS 함수도 `drawZones`→`draw_table_zones`, `fillChildrenIn`→`fill_children`).
   - 의미 토큰 예시(도메인-속성-역할): `ed`→`page_contents_editor`, `ta`→`page_body_textarea`, `fd`→`upload_formdata`, `fr`→`editor_frame_rect`, `cont`→`editor_container_rect`, `g`→`table_cell_grid`, `cv`→`cover_cell`, `ri/ci`→`row_index/col_index`, `cs/rs`→`col_span/row_span`, `tr/td`→`table_row/table_cell`, `dt`→`draft_started_at`, `nn`→`is_nullable_now`, `sw`→`background_swatch`, `menu`→`slash_format_menu`, `umenu`→`mention_menu`, `pop`→`bubble_pop`, `dragId`→`dragged_page_id`.
   - 상수: `ITEMS`→`SLASH_FORMAT_ITEMS`, `TEMPLATES`→`PAGE_TEMPLATES`, `COLOR_MAP`→`THEME_COLOR_MAP`, `BG_COLORS`→`CELL_BACKGROUND_COLORS`, `BLANK_TABLE`/`CSRF_TOKEN`/`MEMBER_USERS` 유지.
   - 함수 예시: `cols`→`insert_column_layout`, `block`→`switch_block_format`, `pick`→`open_file_picker`, `clickBtn`→`click_toolbar_button`, `rcOf`→`cell_rc_of`, `plus`→`create_zone_plus`, `setVal`→`set_input_value`, `clickNav`→`click_and_wait_nav`.
   - 주의: 치환 함정(네이밍 절) — `u.`/`sc.` 중간 타격, 매크로 이름, 헤더 키 `X-CSRF-Token`, 템플릿 `{{ }}` 변수. 파일별 일괄 치환 후 `node verify.mjs` 125체크로 회수.
2. **오픈소스 IDE 재조사 후 교체 (GPL → 상용 안전 라이선스)** — 후보를 지금 정하지 말 것.
   - 재조사 기준: **라이선스(MIT/Apache/BSD — GPL·상용 듀얼 제외 또는 명확한 상용 경로)**, **GitHub stars·커밋 빈도·유지보수 조직**, 커뮤니티(다운로드/이슈 반응), 한국어 지원, 표·펼침·위젯 이식성, 번들 크기, 문서 품질.
   - 출발점(고정 아님): TipTap/ProseMirror, Lexical, Quill, Milkdown, Plate, BlockNote, Slate, CKEditor5(라이선스 확인 필수), Editor.js — **별점/커뮤니티 재조사로 다시 뽑고 결정 이유를 여기(또는 커밋)에 기록**.
   - 갈아탈 때 건드릴 곳: `editor.js`(init·`images_upload_handler`·툴바·플러그인·quickbars·`content_css`), `app/static/tinymce/` 벤더링(`tools/fetch-tinymce.{ps1,sh}` 폐기), `editor.css`의 `body`→`#tox` 셀렉터, `page_edit.html` script 태그, **`verify.mjs` 셀렉터**(`.tox-edit-area__iframe`·`.tox-tbtn`·`.tox-collection__item`·`.tox-insert-table-picker`·`translate('Bold')`), 오버레이 좌표계 앵커(`ed.container`/iframe rect).
   - 유지할 것: 한국어(`ko_KR`), 업로드 API(`X-CSRF-Token`), 상대경로(`convert_urls:false` 효과), 표 셀 병합 rect 알고리즘(`cellGrid`/`mergeCells`/`splitCells` — 편집기 비의존이라 그대로 이식).
   - 교체 전 준비: 핸들/바/버블/존 오버레이를 편집기 비의존 함수로 분리 — `cellGrid`·`selFromRect`·`frameXY`가 시작점.
