# 컨플루언스 스타일 위키 📚

컨플루언스(Confluence)와 비슷하게 생긴 **문서화·협업 장난감 서비스**.
파이썬(FastAPI + Jinja2) + 전용 PostgreSQL, 도커로 로컬 구동.

## 실행

```powershell
# 최초 1회 — 에디터(TinyMCE 6.8.6 + 한국어 팩)를 호스트로 내려받기
powershell -ExecutionPolicy Bypass -File tools\fetch-tinymce.ps1

# 기동 (소스/정적은 마운트 — 코드 고쳐도 재빌드 불필요, uvicorn이 자동 reload)
docker compose up -d --build   # requirements 바뀔 때만 --build
```

- 웹: <http://127.0.0.1:9088> (localhost만 노출)
- DB: <http://127.0.0.1:9032> — `wiki/wiki/wiki` (사용자/비밀번호/DB명)
- 기존 도커 자산(librechat MongoDB 등)과 **완전 격리**: 별도 포트·별도 볼륨 `confluence-toy_confluence-toy_pgdata`·첨부파일은 `./data/uploads` 바운트
- 이미지는 pip 의존성만 담고, `./app` 전체(코드+템플릿+정적)를 마운트

### 데모 계정

| 아이디 | 비밀번호 | 권한 |
|---|---|---|
| `admin` | `admin123` | 전역 관리자 (모든 스페이스 + 사용자 관리) |
| `editor` | `editor123` | 박편집 — 스페이스 편집자 |
| `viewer` | `viewer123` | 최구경 — 구경꾼 |

## 기능 (컨플루언스 흉내)

- **스페이스** — 팀/프로젝트 단위 공간, 아이콘/키/설명, 구성원·역할 관리 (구경꾼/편집자/관리자)
- **페이지 트리** — 사이드바 + 스페이스 뷰 트리, 하위 페이지, 위/아래 정렬, 이동
- **에디터** — TinyMCE(한국어): 폰트·크기·색상, **표**, **이미지(업로드→인라인)**, 코드블록, 인용, 링크, 이모티콘, 템플릿(회의록/주간보고/빈 표), 붙여넣기 이미지
- **버전 히스토리** — 저장마다 스냅샷, 줄 단위 **diff 비교**, **복원**
- **첨부파일** — 페이지 패널 업로드/다운로드, 업로더·관리자만 삭제, 이미지는 에디터에서도 업로드
- **코멘트** — 페이지 하단, 자동 링크
- **라벨** — 칩, 클릭하면 라벨 검색
- **검색** — 제목+본문 전문, 하이라이트, 스페이스/라벨 필터
- **대시보드** — 내 스페이스 카드 + 최근 활동 피드
- **관리자** — 사용자 생성/이름/비밀번호/관리자 권한
- 세션 쿠키 로그인 + CSRF(전 POST), 본문/코멘트 새니타이즈(bleach)

## 검증

```powershell
npm install            # 최초 1회 (puppeteer-core)
node verify.mjs        # 브라우저 전 과정 검증 — 스크린샷 data/shots/
```

`verify.mjs`가 로그인→트리→에디터(키보드 입력/표/이미지 업로드)→저장→코멘트→라벨→첨부→히스토리/diff/복원→검색→새 스페이스→정렬→삭제→권한(뷰어/편집자)→관리자→다운로드 헤더까지 확인하고 PASS/FAIL을 출력한다.

## 구조

```
app/
  main.py          앱·미들웨어(세션/CSRF)·예외페이지
  templating.py    템플릿 환경 단일본 (필터/글로블)
  models.py        User/Space/SpaceMember/Page/PageVersion/Comment/Label/Attachment
  deps.py          현재사용자/역할/플래시/트리 헬퍼
  security.py      pbkdf2 해시
  textutil.py      sanitize/평문화/하이라이트/diff/포맷터
  seed.py          데모 데이터 (사용자 0명일 때만)
  routers/         auth · spaces · pages · attachments · search · admin
  templates/       base + 화면 (한국어)
  static/          wiki.css · editor.css · wiki.js · editor.js · tinymce/(fetch 스크립트)
tools/
  fetch-tinymce.ps1   TinyMCE 6.8.6 + ko_KR 호스트 벤더링
compose.yaml       db(9032) + web(9088, 소스 마운트+reload)
Dockerfile         pip만 — 재빌드는 requirements 변경 시
verify.mjs         브라우저 검증 (puppeteer-core + Chrome)
data/uploads/      첨부파일 (바운 마운트)
```
