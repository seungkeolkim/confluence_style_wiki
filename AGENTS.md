# AGENTS.md

컨플루언스 흉내 위키/협업툴 장난감 서비스. 파이썬, 로컬 구동.

## 현재 상태
- 스캐폴딩 전. 소스는 `README.md` 하나뿐 (git, 설정, 매니페스트, opencode.json 없음).
- git 미초기화 — `git init`/커밋 규칙은 물어볼 것.
- 아직 실행·테스트 명령이 없음. 스캐폴딩 후 실제 검증 명령(단일 테스트, 마이그레이션 등)을 이 파일에 기록할 것.

## 시작 게이트 (가장 중요)
- 스펙 합의까지만 옴. 사용자는 **"아직 작업 시작하지 마!"** 라고 명시함 → 코딩 착수는 사용자가 승인할 때만.
- 합의된 작업 순서: ① docker-compose + postgres → ② FastAPI 스캐폴딩 → ③ 로그인/세션/권한 → ④ 스페이스/페이지 트리 CRUD → ⑤ 에디터+버전 히스토리 → ⑥ 첨부파일 → ⑦ 검색/댓글 → ⑧ (선택) Caddy 연결.

## 확정된 기술 결정
- **웹**: FastAPI + Jinja2 서버 렌더링 (Flask/Django 아님)
- **DB**: 전용 PostgreSQL 컨테이너 — 호스트 포트 **9032**, 볼륨 **`confluence-toy_pgdata`** (기존 자산과 완전 격리)
- **앱 포트**: 9000번대 — **9088** 제안됨
- **인증**: SSO 없음. id/비밀번호 + 세션 쿠키
- **권한**: 스페이스 단위 viewer/editor/admin (+ 관리자 페이지)
- **에디터**: 마크다운. **첨부파일**: 페이지 단위 업로드, 이미지 인라인
- **기능**: 스페이스 → 페이지 트리(부모-자식, 사이드바) → 본문 → 버전 히스토리(diff) → 제목+본문 전체 검색 → 댓글 → 라벨

## 도커 호스트 주의사항 (겹침 사전조사 완료)
- 실행 중: `caddy`(443, 8789), `comfy-home-server`(8388), `librechat`(8588), `librechat-mongodb`(27017 내부전용), `collection-viewer-web`(8630)
- 프로세스가 잡은 포트: 8188, 8288, 8488, 8788, 28894 (+ 위 도커 매핑)
- **MongoDB는 librechat 전용** — 네트워크 `llm-home-server-librechat_default` 내부만 노출. 재사용/건드리지 말 것 (사용자가 겹칠까 봐 경계함)
- 정지 상태(포트 점유 중): qdrant(6333-6334), ollama(11434/5), open-webui(3000), searxng(8061), task-ticket-management-system
- 9000번대 포트는 전부 비어 있음
- 고아 볼륨: `librechat_pgdata2` (컨테이너 없음) — 건드릴 것 아님
- **Caddy**가 집 앞 프록시: Caddyfile은 `..\llm-home-server\config\Caddy\Caddyfile` (바운드로 마운트). DDNS 호스트명 → `host.docker.internal:28894` 중계. 나중에 위키를 `/wiki` 경로로 추가할 여지 있음

## 환경
- Windows + PowerShell 셸 — `docker inspect --format`은 `{{...}}`를 단일따옴표로 (이중따옴표/`range`는 깨짐)
- Docker Desktop (WSL2)
- 작업 디렉터리: `C:\Users\azzib\Desktop\workspace_local\confluence_style_wiki`

## 언어
- 사용자 소통 + README/문서/UI 문구 모두 **한국어**.
