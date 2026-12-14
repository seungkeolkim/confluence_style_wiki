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
- **페이지 트리** — 뷰·스페이스 좌측 사이드바, 하위 페이지, 필터, 펼침/접기, 행 메뉴(하위/이름/이동/복사/링크/삭제), **드래그앤드롭(앞/뒤/안쪽)**, ▲▼ 정렬
- **에디터** — TinyMCE(한국어): 폰트·크기·색상, 표(버튼+컨텍스트 도구), 이미지(업로드/정렬/캡션/alt), 코드블록, 인용, 템플릿
  - **슬래시 메뉴 `/`** — 본문·제목1-3·불릿/번호/체크·인용·코드·표·이미지·파일추가·링크·이모지·날짜·펼침·목차·상태·정보/주의/팁 패널·멘션·템플릿·구분선
  - **`@` 멘션** · **인라인 코멘트** — 본문 글자 선택 → 💬 버블 → 코멘트 → 본문 마커 + 패널(해결/재오픈/삭제/본문으로)
  - **본문 블록** — 목차(저장 시 헤더 자동 생성), 펼침(Expand), 정보/주의/팁 패널, 상태 배지, 파일 칩
- **이동** — 모달(스페이스 × 상위 페이지) / 복사 / 이름 인라인 변경 / 트리 드래그
- **버전 히스토리** — 저장마다 스냅샷 + **변경 메모 칩**, 줄 단위 **diff 비교**, **복원(메모 입력)**, **버전 삭제(뒤 번호 재번등)**, 읽기 전용 뷰
- **첨부파일** — 패널 업로드/다운로드(원본 이름), 에디터 이미지 업로드, 업로더·관리자만 삭제
- **코멘트** — 페이지 하단(자동 링크) + 인라인 코멘트
- **라벨** — 칩, 클릭하면 라벨 검색 · **검색** — 제목+본문 전문, 하이라이트, 스페이스/라벨 필터
- **뷰어** — 좌측 트리, 브레크럼, ⋯ 메뉴(링크 복사/페이지 정보/이동/복사/히스토리/삭제), 하위 페이지, 첨부, 코멘트
- **대시보드** — 내 스페이스 카드 + 최근 활동 피드 · **관리자** — 사용자 생성/이름/비밀번호/관리자 권한
- 세션 쿠키 로그인 + CSRF(전 POST), 본문/코멘트 새니타이즈(bleach)

## 검증

```powershell
npm install            # 최초 1회 (puppeteer-core)
node verify.mjs        # 브라우저 전 과정 검증 — 스크린샷 data/shots/
```

`verify.mjs`가 74체크: 로그인→트리→에디터(슬래시 메뉴/표/이미지 업로드/키보드 입력)→저장→코멘트→라벨→첨부→히스토리(메모/diff/복원/버전 삭제)→검색→새 스페이스→정렬→삭제→슬래시·목차·펼침·패널→인라인 코멘트→이동 모달→트리 드래그→이름 변경→페이지 정보→권한(뷰어/편집자)→관리자→다운로드 헤더까지 확인하고 PASS/FAIL을 출력한다. 스크린샷 `data/shots/`.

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
