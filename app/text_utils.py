"""HTML 새니타이즈, 평문 추출, 하이라이트, diff, 시간/크기 포맷터."""
import re
from datetime import datetime, timezone
from html import unescape, escape as esc
from difflib import SequenceMatcher

import bleach
from bleach.css_sanitizer import CSSSanitizer

_ALLOWED_TAGS = [
    "a", "abbr", "article", "aside", "b", "blockquote", "br", "caption", "cite",
    "code", "col", "colgroup", "dd", "del", "details", "div", "dl", "dt", "em",
    "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6",
    "header", "hr", "i", "img", "ins", "kbd", "li", "mark", "ol", "p", "pre",
    "q", "s", "samp", "section", "small", "source", "span", "strong", "sub",
    "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr",
    "u", "ul", "var", "video", "audio", "iframe", "font", "nav",
]

_CSS = CSSSanitizer(
    allowed_css_properties=[
        "color", "background", "background-color", "font-size", "font-family",
        "font-weight", "font-style", "text-align", "text-decoration",
        "text-transform", "vertical-align", "white-space", "width", "height",
        "max-width", "min-width", "margin", "margin-top", "margin-bottom",
        "margin-left", "margin-right", "padding", "padding-top", "padding-bottom",
        "padding-left", "padding-right", "border", "border-top", "border-bottom",
        "border-left", "border-right", "border-collapse", "border-color",
        "line-height", "letter-spacing", "list-style-type", "float", "clear",
        "display", "overflow", "direction", "opacity",
    ],
)

_ALLOWED_ATTRS = {
    "*": ["class", "style", "title", "id", "dir", "data-mark", "data-toc", "data-parent",
          "data-widget", "data-label", "data-since", "data-user", "data-sort",
          "data-key", "data-done", "data-page"],
    "a": ["href", "target", "rel", "name", "id", "data-style", "data-label"],
    "img": ["src", "alt", "width", "height", "loading"],
    "td": ["colspan", "rowspan", "width", "height", "valign"],
    "th": ["colspan", "rowspan", "width", "height", "valign", "scope"],
    "col": ["span", "width"],
    "colgroup": ["span"],
    "ol": ["start", "type", "reversed"],
    "ul": ["type"],
    "pre": ["class"],
    "code": ["class", "data-language"],
    "blockquote": ["cite"],
    "table": ["width", "border", "cellpadding", "cellspacing", "style"],
    "iframe": ["src", "width", "height", "frameborder", "allowfullscreen", "allow"],
    "video": ["src", "controls", "width", "height", "poster"],
    "audio": ["src", "controls"],
    "source": ["src", "type"],
    "q": ["cite"],
    "abbr": ["title"],
    "font": ["face", "size", "color"],
    "td ": [],
}
_ALLOWED_ATTRS.pop("td ", None)

_PROTOCOLS = ["http", "https", "mailto", "data"]

_BLOCK_END = re.compile(r"(?i)</(p|div|li|tr|h[1-6]|blockquote|pre|figcaption|td|th|table|ul|ol|figure|caption|section|article|aside|header|footer|dd|dt)>")
_BR = re.compile(r"(?i)<br\s*/?>")
_TAG = re.compile(r"<[^>]+>")
_URL = re.compile(r"(?<![\(\"'>])(https?://[^\s<>()\"']+[^\s<>()\"'.,;:!?)\]}])")
_AVATAR_COLORS = ["#0052cc", "#de350b", "#ff8b00", "#36b37e", "#6554c0", "#00a3bf", "#ff5630", "#42526e"]


def sanitize_html(html: str) -> str:
    if not html:
        return ""
    return bleach.clean(
        html,
        tags=_ALLOWED_TAGS,
        attributes=_ALLOWED_ATTRS,
        protocols=_PROTOCOLS,
        strip=True,
        strip_comments=True,
        css_sanitizer=_CSS,
    )


def html_to_text(html: str) -> str:
    chunk = _BLOCK_END.sub("\n", html or "")
    chunk = _BR.sub("\n", chunk)
    chunk = _TAG.sub(" ", chunk)
    chunk = unescape(chunk)
    lines = [" ".join(line.split()) for line in chunk.split("\n")]
    out: list[str] = []
    for line in lines:
        if line or (out and out[-1]):
            out.append(line)
    return "\n".join(out).strip()


def snippet(text: str, query: str, width: int = 100) -> str:
    """검색 결과 요약 — 매칭 위치 주변을 <mark>로 감싸 반환."""
    lowered = (text or "").lower()
    lowered_query = (query or "").lower()
    found_index = lowered.find(lowered_query) if lowered_query else -1
    if found_index < 0:
        window_text = text[: width * 2]
        return esc(window_text) + ("…" if len(text) > width * 2 else "")
    start = max(0, found_index - width)
    end = min(len(text), found_index + len(query) + width)
    chunk = text[start:end]
    window_text = chunk
    head = "…" if start > 0 else ""
    tail = "…" if end < len(text) else ""
    match = re.search(re.escape(query), window_text, re.IGNORECASE)
    if not match:
        return head + esc(window_text) + tail
    return (
        head + esc(window_text[: match.start()])
        + "<mark>" + esc(chunk[match.start(): match.end()]) + "</mark>"
        + esc(window_text[match.end():]) + tail
    )


def highlight(text: str, query: str) -> str:
    if not query:
        return esc(text)
    parts = re.split(re.escape(query), text, flags=re.IGNORECASE)
    out = [esc(parts[0])]
    for part in parts[1:]:
        out.append("<mark>" + esc(query) + "</mark>" + esc(part))
    return "".join(out)


def diff_lines(old: str, new: str) -> str:
    """줄 단위 diff → ins/del 마크 HTML."""
    old_lines = (old or "").split("\n")
    new_lines = (new or "").split("\n")
    matcher = SequenceMatcher(None, old_lines, new_lines, autojunk=False)
    rows: list[str] = []
    for opcode, old_start, old_end, new_start, new_end in matcher.get_opcodes():
        if opcode == "equal":
            for line in old_lines[old_start:old_end]:
                rows.append(f'<div class="dl dl-eq">{esc(line) or "&nbsp;"}</div>')
        else:
            if opcode in ("replace", "delete"):
                for line in old_lines[old_start:old_end]:
                    rows.append(f'<div class="dl dl-del"><span>-</span>{esc(line) or "&nbsp;"}</div>')
            if opcode in ("replace", "insert"):
                for line in new_lines[new_start:new_end]:
                    rows.append(f'<div class="dl dl-ins"><span>+</span>{esc(line) or "&nbsp;"}</div>')
    return "".join(rows)


def autolink(text: str) -> str:
    """코멘트용: 이스케이프 → 줄바꿈 <br> → URL 링크."""
    chunk = esc(text or "")
    chunk = _URL.sub(lambda match: f'<a href="{match.group(1)}" target="_blank" rel="nofollow">{match.group(1)}</a>', chunk)
    return chunk.replace("\n", "<br>")


def human_size(byte_size: int) -> str:
    if byte_size < 1024:
        return f"{byte_size} B"
    if byte_size < 1024 * 1024:
        return f"{byte_size / 1024:.1f} KB"
    return f"{byte_size / 1024 / 1024:.1f} MB"


def ago(moment: datetime, now: datetime | None = None) -> str:
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    now = now or datetime.now(timezone.utc)
    seconds = (now - moment).total_seconds()
    if seconds < 45:
        return "방금"
    if seconds < 3600:
        return f"{int(seconds // 60)}분 전"
    if seconds < 86400:
        return f"{int(seconds // 3600)}시간 전"
    if seconds < 86400 * 7:
        return f"{int(seconds // 86400)}일 전"
    return moment.strftime("%Y.%m.%d")


def avatar_color(name: str) -> str:
    return _AVATAR_COLORS[sum(ord(character) for character in (name or "?")) % len(_AVATAR_COLORS)]


def avatar_initial(name: str) -> str:
    return (name or "?").strip()[:1] or "?"


# ── 컨플루언스 흉내: 헤더 id / 목차 / 인라인 코멘트 ─────────────
_H_TAG = re.compile(r"<h([1-6])([^>]*)>(.*?)</h\1>", re.S)
_TOC_PH = re.compile(r'<div class="wiki-toc"[^>]*>\s*</div>')


def _slug(chunk: str) -> str:
    chunk = re.sub(r"[^0-9a-z가-힣ㄴㅁㅂㄷㄹㅅㅈㅊㅋㅌㅍㅎ\-_ ]", "", (chunk or "").lower())
    chunk = re.sub(r"\s+", "-", chunk.strip())
    return chunk[:60] or "h"


def ensure_heading_ids(html: str) -> str:
    """모든 헤더에 id 부여 (목차/앵커용)."""
    seen: dict[str, int] = {}

    def replace_heading(match):
        level, attrs, inner = match.group(1), match.group(2), match.group(3)
        if re.search(r"\sid=", attrs):
            return match.group(0)
        text = _TAG.sub("", inner)
        base = _slug(unescape(text))
        seen[base] = seen.get(base, 0) + 1
        heading_id = base if seen[base] == 1 else f"{base}-{seen[base]}"
        return f"<h{level}{attrs} id=\"{heading_id}\">{inner}</h{level}>"

    return _H_TAG.sub(replace_heading, html)


def fill_toc(html: str) -> str:
    """<div class="wiki-toc"></div> 자리살에 헤더 목차 내기."""
    if 'class="wiki-toc"' not in html:
        return html
    items = []
    for match in _H_TAG.finditer(html):
        level = int(match.group(1))
        inner = match.group(3)
        text = unescape(_TAG.sub("", inner)).strip()
        id_match = re.search(r'\sid="([^"]+)"', match.group(2))
        heading_id = id_match.group(1) if id_match else _slug(text)
        items.append((level, heading_id, text))
    if not items:
        return _TOC_PH.sub('<nav class="wiki-toc"><div class="wiki-toc-title">목차</div></nav>', html, count=1)
    rows = "".join(
        f'<li class="lvl{level}"><a href="#{heading_id}">{esc(text)}</a></li>' for level, heading_id, text in items
    )
    nav = f'<nav class="wiki-toc"><div class="wiki-toc-title">목차</div><ul>{rows}</ul></nav>'
    return _TOC_PH.sub(nav, html, count=1)


def wrap_inline(html: str, inline_comments) -> str:
    """인라인 코멘트 앵커(앞/뒤/선택 텍스트) 찾아 본문에 <span class="ic"> 씌우기.

    ics: anchor_before/anchor_after/anchor_selected/resolved/id 속성 객체.
    """
    parts = re.split(r"(<[^>]+>)", html)
    for inline_comment in inline_comments:
        selected = inline_comment.anchor_selected or ""
        if not selected:
            continue
        plain = "".join(part for index, part in enumerate(parts) if index % 2 == 0)
        selected_index = plain.find(selected)
        if selected_index < 0:
              continue
        anchor_before = (inline_comment.anchor_before or "")[-40:]
        if anchor_before and not plain[max(0, selected_index - 90):selected_index].endswith(anchor_before[-20:]):
            # 앵커가 살짝 어긋나면 그냥 진행 (첫 일치)
            pass
        start, end = selected_index, selected_index + len(selected)
        done = " inline-mark-done" if getattr(inline_comment, "resolved", False) else ""
        out = []
        pos = 0
        for index, part in enumerate(parts):
            if index % 2 == 1:
                out.append(part)
                continue
            part_start, part_end = pos, pos + len(part)
            pos = part_end
            if part_end <= start or part_start >= end:
                out.append(part)
                continue
            cut_start = max(start, part_start) - part_start
            cut_end = min(end, part_end) - part_start
            middle = part[cut_start:cut_end]
            out.append(part[:cut_start] + f'<span class="inline-mark{done}" data-mark="{inline_comment.id}">{middle}</span>' + part[cut_end:])
        html = "".join(out)
        parts = re.split(r"(<[^>]+>)", html)
    return html


def words(text: str) -> int:
    return len((text or "").split())
