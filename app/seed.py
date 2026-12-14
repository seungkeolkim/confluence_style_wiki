"""데모 시드 — 관리자/편집자/구경꾼, 스페이스 2개, 표·이미지·코드 데모 페이지.

빈 DB(사용자 0명)일 때만 동작. 업로드 디렉터리에 샘플 파일도 생성.
"""
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import UPLOAD_DIR
from .models import Attachment, Comment, InlineComment, Label, Page, PageAccess, PageVersion, PageWatch, Space, SpaceMember, SpaceWatch, User
from .security import hash_password
from .text_utils import html_to_text, sanitize_html

_SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">
<rect width="320" height="160" rx="10" fill="#e9f2ff"/>
<rect x="16" y="16" width="288" height="128" rx="8" fill="#fff" stroke="#dfe1e6"/>
<circle cx="70" cy="66" r="22" fill="#0052cc"/>
<text x="70" y="73" font-family="sans-serif" font-size="18" fill="#fff" text-anchor="middle">W</text>
<text x="112" y="60" font-family="sans-serif" font-size="17" font-weight="700" fill="#172b4d">위키 데모 이미지</text>
<text x="112" y="84" font-family="sans-serif" font-size="13" fill="#626f86">TinyMCE로 올린 첨부파일처럼 동작</text>
<rect x="16" y="112" width="288" height="32" rx="6" fill="#f4f5f7"/>
<text x="30" y="133" font-family="sans-serif" font-size="12" fill="#44546f">img src="/attachments/.../raw" — 인라인 서빙</text>
</svg>"""

_TXT = """메모 파일 데모
==============
컨플루언스처럼 페이지에 첨부파일을 걸어두는 걸 시연하는 텍스트 파일.

- 패널에서 업로드
- 목록에서 다운로드
- 업로더/스페이스 관리자만 삭제
"""

_START_BODY = """<h2>인트로</h2>
<p>이건 <strong>컨플루언스 스타위 위키</strong> 장난감 서비스예요. <span style="color:#0052cc;font-weight:700">스페이스 → 페이지 트리 → 본문</span> 구조로 되어 있고, 버전 히스토리와 코멘트, 라벨, 첨부파일을 지원해요.</p>
<ul><li>왼쪽 트리에서 페이지를 골라보세요.</li><li>상단 검색창으로 제목/본문을 찾아보세요.</li><li><span style="font-size:20px">큰 글자</span>도 <span style="color:#de350b">색상</span>도 <code>인라인 코드</code>도 가능해요</li></ul>
<blockquote> tip — 페이지 우측 위 '편집' 버튼으로 들어간 뒤 표·이미지·코드블록도 넣어보세요. </blockquote>
<h2>페이지 트리</h2>
<p>하위 페이지는 트리에서 <mark>＋</mark> 버튼으로 만들 수 있어요. <a href="/pages/{meeting_id}">회의록 템플릿</a>이 하위 페이지 예시예요.</p>
<h2>위젯</h2>
<div class="wiki-decision"><span class="wd-ico">✔</span><b>결정</b> — 결정 항목은 아래 라벨 목록 위젯으로 모아요.</div>
<div class="wiki-widget" data-widget="labels" data-label="결정" data-sort="updated"></div>
<div class="wiki-actions" data-page="0"><div class="wiki-action" data-key="seed-check" data-done="0" data-user=""><span class="wa-box"></span>&nbsp;위젯 하나씩 눌러보기</div><div class="wiki-action" data-key="seed-label" data-done="1" data-user=""><span class="wa-box"></span>&nbsp;이 페이지에 라벨 붙이기</div></div>
<h2>링크</h2>
<p>카드 · 주소 · 글자 — 링크를 <a class="wiki-link" data-style="card" data-label="표와 이미지" href="/pages/2">표와 이미지</a> <a class="wiki-link" data-style="text" data-label="팀 규칙" href="/pages/5">팀 규칙</a> <a class="wiki-link" data-style="url" data-label="위키 대시보드" href="http://127.0.0.1:9088/">위키 대시보드</a> 식으로 골라 봐요.</p>"""

_TABLE_BODY = """<h2>표 (Table)</h2>
<p>컨플루언스 에디터처럼 표를 넣고 편집할 수 있어요.</p>
<table><thead><tr><th>기능</th><th>계정</th><th>권한</th></tr></thead>
<tbody>
<tr><td>관리</td><td>admin / admin123</td><td>스페이스 관리 + 사용자 관리</td></tr>
<tr><td>편집</td><td>editor / editor123</td><td>페이지 쓰기·첨부·코멘트</td></tr>
<tr><td>구경</td><td>viewer / viewer123</td><td>보기·코멘트</td></tr>
</tbody></table>
<h2>폰트·색상</h2>
<p><span style="font-size:26px;font-weight:700">26pt 굵게</span> · <span style="color:#ff5630">주황색</span> · <span style="background-color:#fff0b3">노란 밑줄?</span> · <em>기울임</em> · <s>취소선</s></p>
<h2>코드 블록</h2>
<pre><code class="language-python">def wiki(page):
    return page.tree + page.history  # 재밌게 만들어보세요</code></pre>
<h2>이미지 (첨부파일)</h2>
<figure class="image"><img src="/attachments/{img_id}/raw" alt="데모 이미지"><figcaption>아래 첨부파일 패널에도 same 파일로 걸려 있어</figcaption></figure>"""

_MEETING_BODY = """<h2>회의록</h2>
<p><strong>일시</strong>: 2026-12-14 14:00 · <strong>참석</strong>: 김관리자, 박편집</p>
<h3>안건</h3>
<ol><li>위키 시연</li><li>다음 스프린트</li></ol>
<h3>논의</h3>
<p>표·이미지·코멘트 확인. 다음 시간에는 <span style="color:#36b37e">권한 시연</span>.</p>
<h3>결정사항</h3>
<ul><li>매주 월요일 기록</li><li>라벨은 소문자</li></ul>"""

_PERM_BODY = """<h2>권한 시연</h2>
<p>스페이스마다 역할이 달라요. <strong>viewer</strong>(최구경)로 로그인하면 이 페이지에서 '편집' 버튼이 안 보여요.</p>
<table><thead><tr><th>역할</th><th>보기</th><th>쓰기/첨부</th><th>구성원 관리</th></tr></thead>
<tbody>
<tr><td>구경꾼</td><td>⭕</td><td>—</td><td>—</td></tr>
<tr><td>편집자</td><td>⭕</td><td>⭕</td><td>—</td></tr>
<tr><td>관리자</td><td>⭕</td><td>⭕</td><td>⭕</td></tr>
</tbody></table>
<p>전역 관리자(admin)는 모든 스페이스를 보고 <code>/admin/users</code>에서 계정을 관리해요.</p>
<p>이 페이지는 <b>보기/편집 제한</b> 시연용 — 편집자·관리자만 들어오세요. 구경꾼은 403.</p>"""

_TEAM_BODY = """<h2>팀 규칙</h2>
<ul><li>문서 트리 루트는 <strong>시작하기</strong></li><li>회의록은 <a href="/pages/{meeting_id}">회의록 템플릿</a> 복제</li><li>라벨: <code>규칙</code>, <code>가이드</code></li></ul>
<h2>온보딩</h2>
<ol><li>계정 받기 (관리자 → 사용자 관리)</li><li>스페이스 초대 받기 (구성원/권한)</li><li>첫 페이지 만들기</li></ol>"""


def _mk_page(session: Session, space: Space, title: str, body: str, icon: str,
 parent: Page | None, author: User, rank: int) -> Page:
    clean = sanitize_html(body)
    page = Page(space_id=space.id, parent_id=parent.id if parent else None,
 title=title, icon=icon, body_html=clean, body_text=html_to_text(clean),
 rank=rank, created_by=author.id)
    session.add(page)
    session.flush()
    session.add(PageVersion(page_id=page.id, number=1, title=title, body_html=clean,
                       body_text=html_to_text(clean), summary="만들기",
                       action="create", author_id=author.id))
    return page


def seed(session: Session) -> None:
    if session.execute(select(func.count(User.id))).scalar_one():
        return
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    admin_user = User(username="admin", display_name="김관리자", password_hash=hash_password("admin123"), is_admin=True)
    editor_user = User(username="editor", display_name="박편집", password_hash=hash_password("editor123"))
    viewer_user = User(username="viewer", display_name="최구경", password_hash=hash_password("viewer123"))
    session.add_all([admin_user, editor_user, viewer_user])
    session.flush()

    dev_space = Space(key="DEV", name="개발 노트", icon="🛠️",
                description="위키 장난감 데모 스페이스. 표·이미지·히스토리·권한 시연용.",
                created_by=admin_user.id)
    team_space = Space(key="TEAM", name="팀 위키", icon="📖",
                 description="규칙과 온보딩. 구경꾼도 들어와서 코멘트 달아보세요.",
                 created_by=admin_user.id)
    session.add_all([dev_space, team_space])
    session.flush()
    session.add_all([
        SpaceMember(space_id=dev_space.id, user_id=admin_user.id, role="admin"),
        SpaceMember(space_id=dev_space.id, user_id=editor_user.id, role="editor"),
        SpaceMember(space_id=dev_space.id, user_id=viewer_user.id, role="viewer"),
        SpaceMember(space_id=team_space.id, user_id=admin_user.id, role="admin"),
        SpaceMember(space_id=team_space.id, user_id=viewer_user.id, role="viewer"),
    ])

    # 첨부파일: svg 이미지 + txt 메모 (아래에서 페이지 id 확정 후 쓰기)
    start_page = _mk_page(session, dev_space, "시작하기", _START_BODY.replace("{meeting_id}", "0"), "🚀", None, admin_user, 1)
    table_page = _mk_page(session, dev_space, "표와 이미지", _TABLE_BODY.replace("{img_id}", "0"), "📊", None, editor_user, 2)
    meeting_page = _mk_page(session, dev_space, "회의록 템플릿", _MEETING_BODY, "📝", start_page, editor_user, 1)
    permission_page = _mk_page(session, dev_space, "권한 시연", _PERM_BODY, "🔐", None, admin_user, 3)
    permission_page.view_locked = True
    permission_page.edit_locked = True
    session.add_all([
        PageAccess(page_id=permission_page.id, role="editor", can_view=True, can_edit=True),
        PageAccess(page_id=permission_page.id, role="admin", can_view=True, can_edit=True),
    ])
    onboarding_page = _mk_page(session, team_space, "팀 규칙", _TEAM_BODY.replace("{meeting_id}", "0"), "📏", None, admin_user, 1)
    session.flush()
    session.add_all([
        Label(page_id=start_page.id, name="시작"),
        Label(page_id=table_page.id, name="결정"),
        Label(page_id=meeting_page.id, name="결정"),
        Label(page_id=meeting_page.id, name="회의"),
    ])

    # 첨부파일: svg 이미지 + txt 메모
    svg_relative = "DEV/" + str(table_page.id) + "/seed-demo.svg" if table_page else "DEV/0/seed-demo.svg"
    txt_relative = "DEV/" + str(table_page.id) + "/seed-memo.txt" if table_page else "DEV/0/seed-memo.txt"
    (UPLOAD_DIR / svg_relative).parent.mkdir(parents=True, exist_ok=True)
    (UPLOAD_DIR / svg_relative).write_text(_SVG, encoding="utf-8")
    (UPLOAD_DIR / txt_relative).write_text(_TXT, encoding="utf-8")
    onboarding_page.body_html = _TEAM_BODY.replace("{meeting_id}", str(meeting_page.id))
    onboarding_page.body_text = html_to_text(onboarding_page.body_html)

    # 트리 안테나: 시작하기 본문의 링크/버전 채우기 (v1은 placeholder, v2가 실제 링크)
    start_page.body_html = _START_BODY.replace("{meeting_id}", str(meeting_page.id))
    start_page.body_text = html_to_text(start_page.body_html)
    image_attachment = Attachment(page_id=table_page.id, filename="위키-데모.svg", storage_name=svg_relative,
                         size=len(_SVG.encode()), content_type="image/svg+xml",
                         uploaded_by=editor_user.id)
    text_attachment = Attachment(page_id=table_page.id, filename="메모.txt", storage_name=txt_relative,
                         size=len(_TXT.encode()), content_type="text/plain",
                         uploaded_by=editor_user.id)
    session.add_all([image_attachment, text_attachment])
    session.flush()
    real_image_id = str(image_attachment.id)
    table_page.body_html = _TABLE_BODY.replace("{img_id}", real_image_id)
    table_page.body_text = html_to_text(table_page.body_html)
    # 두 번째 버전 — 히스토리/diff 시연
    version2_html = table_page.body_html.replace("<h2>코드 블록</h2>", "<h2>코드 블록</h2>\n<p>버전 2에서 문단 추가.</p>")
    session.add(PageVersion(page_id=table_page.id, number=2, title=table_page.title, body_html=sanitize_html(version2_html),
                       body_text=html_to_text(version2_html), summary="버전 2에서 문단 추가",
                       action="update", author_id=editor_user.id))
    table_page.body_html = sanitize_html(version2_html)
    table_page.body_text = html_to_text(table_page.body_html)
    # v1도 실제 id로 고쳐야 '복원'이 placeholder(/attachments/0, /pages/0)를 되살리지 않음
    table_version1 = session.execute(select(PageVersion).where(
 PageVersion.page_id == table_page.id, PageVersion.number == 1)).scalar_one()
    table_version1.body_html = sanitize_html(_TABLE_BODY.replace("{img_id}", real_image_id))
    table_version1.body_text = html_to_text(table_version1.body_html)
    start_version1 = session.execute(select(PageVersion).where(
 PageVersion.page_id == start_page.id, PageVersion.number == 1)).scalar_one()
    start_version1.body_html = sanitize_html(_START_BODY.replace("{meeting_id}", str(meeting_page.id)))
    start_version1.body_text = html_to_text(start_version1.body_html)
    onboarding_version1 = session.execute(select(PageVersion).where(
 PageVersion.page_id == onboarding_page.id, PageVersion.number == 1)).scalar_one()
    onboarding_version1.body_html = sanitize_html(onboarding_page.body_html)
    onboarding_version1.body_text = html_to_text(onboarding_version1.body_html)
    session.add(PageVersion(page_id=start_page.id, number=2, title="시작하기",
                       body_html=start_page.body_html, body_text=start_page.body_text,
                       summary="링크 정리", action="update", author_id=admin_user.id))
    session.add(InlineComment(page_id=table_page.id, author_id=viewer_user.id,
                         anchor_before=" · ", anchor_after=" · ", anchor_selected="주황색",
                         body="이 색 시연 — 본문 글자 선택으로 단 코멘트예요!"))
    session.add(PageWatch(page_id=table_page.id, user_id=admin_user.id))
    session.add(SpaceWatch(space_id=dev_space.id, user_id=admin_user.id))

    session.add_all([
        Label(page_id=start_page.id, name="가이드"),
        Label(page_id=table_page.id, name="데모"),
        Label(page_id=table_page.id, name="표"),
        Label(page_id=meeting_page.id, name="템플릿"),
        Label(page_id=onboarding_page.id, name="규칙"),
        Comment(page_id=start_page.id, author_id=admin_user.id,
                body="트리가 잘 보이지? 좌측 ＋ 버튼으로 하위 페이지 만들어보세요.\n표·이미지는 '표와 이미지' 페이지 참고하세요."),
        Comment(page_id=table_page.id, author_id=viewer_user.id,
                body="구경꾼으로도 코멘트 달리는 중 — 편집 버튼만 없어요!"),
    ])
    session.commit()
