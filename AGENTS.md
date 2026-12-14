# AGENTS.md

컨플루언스 흉내 위키/협업툴 장난감 서비스. 파이썬(FastAPI+Jinja2), 도커 구동.

## 상태
- **구현 완료 + 브라우저 검증** (2026-12-14). `docker compose up -d --build` → <http://127.0.0.1:9088>.
- 데모 계정: `admin/admin123`(전역관리자) · `editor/editor123`(편집자) · `viewer/viewer123`(구경꾼). 시드는 **사용자 0명일 때만** 동작 (`app/seed.py`).
- git 저장소 있음 (main). 커밋 메시지는 한국어 관례.

## 실행/검증 명령
```powershell
docker compose up -d --build        # 빌드+기동 (TinyMCE 다운로드가 빌드 단계에 있음)
docker compose logs web --tail 30   # 기동 로그
curl.exe -s http://127.0.0.1:9088/healthz
node verify.mjs                     # 브라우저 전 과정 검증 → data/shots/*.png, PASS/FAIL
docker exec confluence-toy-db psql -U wiki -d wiki -c '\dt'   # 스키마 확인
```
- 스키마 마이그레이션 도구 **없음** — `Base.metadata.create_all` (시작 시). 모델 바꿀 때 컨테이너 재생성 + 필요시 볼륨 삭제: `docker compose down && docker volume rm confluence-toy_confluence-toy_pgdata`.
- `verify.mjs`는 설치된 Chrome을 `puppeteer-core`로 구동 (`CHROME_PATH` 오버라이드, 기본 `C:\Program Files\Google\Chrome\Application\chrome.exe`).
- 시드 리셋: 볼륨 지우고 재시작 (위 주석) 또는 `WIKI_SEED=0`.

## 격리 규칙 (사용자 강제)
- 다른 시스템의 **DB/fs 건드리지 말 것**, 현재 폴더 외 데이터 수정 금지.
- 도커: 컨테이너 `confluence-toy-{db,web}`, 네트워크 `confluence-toy_default`, 포트 `127.0.0.1:9032`(pg)/`127.0.0.1:9088`(web), 볼륨 `confluence-toy_confluence-toy_pgdata`, 업로드는 `./data/uploads` 바운트.
- 호스트에 잡힌 포트(재사용 금지): 443, 8789, 8388, 8588, 8630, 8188, 8288, 8488, 8788, 28894 + 정지중: 6333-4, 11434-5, 3000, 8061.
- librechat의 MongoDB(내부전용)·고아볼륨 `librechat_pgdata2`는 손대지 말 것.
- Caddy(집 앞 프록시, `..\llm-home-server\config\Caddy\Caddyfile`)는 아직 미연결 — `/wiki` 경로 추가 여지만.

## 아키텍처 요점 (파일명만 보면 틀리는 것)
- **템플릿 환경은 `app/templating.py` 단일본** — 라우터마다 `Jinja2Templates()` 만들면 필터/글로블(`ago`·`hsize`·`autolink`·`mark`·`state_user`·`side_spaces`·`app_name`)이 빠져 500. 반드시 `from ..templating import templates`.
- **미들웨어 추가 순서**: `CsrfMiddleware` 먼저, `SessionMiddleware` 나중 → Session이 바깥. CSRF 토큰은 **매 요청** 세션에 생성(게트 hidden input이 그림). 세션 파라미터는 `same_site`(스네이크).
- **미로그인 리다이렉트**: 의존성이 `RedirectResponse`를 *리턴*하면 FastAPI가 `-> User` 주석 때문에 단락 못 함 → `deps.NeedLogin` 예외 + `main.py` 핸들러 패턴.
- **본문 저장 파이프라인**: `sanitize_html`(bleach, CSSSanitizer) → `html_to_text`(검색/diff용 평문) → `PageVersion` 스냅샷(번호+1). 버전 `action`: create/update/restore.
- **TinyMCE 벤더링**: Dockerfile이 npm 레지스트리 tarball을 받아 `app/static/tinymce/`로 전개. tarball 루트는 `package/tinymce.min.js` 형태(중첩 `package/tinymce/` 폴더 **없음**) — 전개 필터 실수 주의. `content_css=/static/css/editor.css`, `convert_urls:false`(상대경로 유지).
- **이미지 업로드**: 에디터 `images_upload_handler` → `POST /api/attachments/upload`(XHR, 헤더 `X-CSRF-Token` 또는 폼 `csrf`) → JSON `{location:/attachments/{id}/raw}`. `raw`는 image/pdf/text만 인라인.
- **권한**: 전역 `is_admin` >> 스페이스 `SpaceMember.role`(viewer<editor<admin). 스페이스 미구성원=403. 코멘트는 viewer도.
- **정렬**: `Page.rank` — 이동/신규는 형제 끝으로, ▲▼는 인접 스왑.
- **세션/플래시**: `request.session`, 플래시 `deps.flash/pop_flash`. 템플릿에서 `request.session.get('csrf')`로 hidden input.

## 환경
- Windows + PowerShell — `docker inspect --format`은 `{{...}}` 단일따옴표. curl 테스트는 URL 인코딩(한글=%ED.., `Get-Content -Raw`는 빈 파일이면 `$null`).
- 도커 빌드 시점만 네트워크 사용(레지스트리/CDN). 런타임은 완전 로컬.
- 시크릿: `.env`의 `WIKI_SECRET_KEY` (gitignore됨, compose 기본값 폴백).
- 업로드 상한 20MB (`WIKI_UPLOAD_MAX_MB`), 세션 7일.

## 검증 체크리스트 (바꿀 때 돌릴 것)
- 라우터/모델 수정 → `node verify.mjs` (22스텝, 스크린샷 `data/shots/`)
- sanitize/템플릿 수정 → 시드 페이지 '표와 이미지'(/pages/2)의 표·색상·이미지가 뷰에서 살아있는지
- 시드 수정 → 볼륨 삭제 후 재시작으로 재현
