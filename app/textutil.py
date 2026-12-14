"""HTML 새니타이즈, 평문 추출, 하이라이트, diff, 시간/크기 포맷터."""
import re
from datetime import datetime, timezone
from html import unescape, escape as esc
from difflib import SequenceMatcher

import bleach
from bleach.css_sanitizer import CSSSanitizer

_ALLOWED_TAGS = [
    "a", "abbr", "article", "aside", "b", "blockquote", "br", "caption", "cite",
    "code", "col", "colgroup", "dd", "del", "div", "dl", "dt", "em", "figcaption",
    "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i",
    "img", "ins", "kbd", "li", "mark", "ol", "p", "pre", "q", "s", "samp",
    "section", "small", "source", "span", "strong", "sub", "sup", "table",
    "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul", "var", "video",
    "audio", "iframe", "font",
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
    "*": ["class", "style", "title", "id", "dir"],
    "a": ["href", "target", "rel", "name"],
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
    s = _BLOCK_END.sub("\n", html or "")
    s = _BR.sub("\n", s)
    s = _TAG.sub(" ", s)
    s = unescape(s)
    lines = [" ".join(ln.split()) for ln in s.split("\n")]
    out: list[str] = []
    for ln in lines:
        if ln or (out and out[-1]):
            out.append(ln)
    return "\n".join(out).strip()


def snippet(text: str, q: str, width: int = 100) -> str:
    """검색 결과 요약 — 매칭 위치 주변을 <mark>로 감싸 반환."""
    low = (text or "").lower()
    ql = (q or "").lower()
    idx = low.find(ql) if ql else -1
    if idx < 0:
        s = text[: width * 2]
        return esc(s) + ("…" if len(text) > width * 2 else "")
    start = max(0, idx - width)
    end = min(len(text), idx + len(q) + width)
    s = text[start:end]
    head = "…" if start > 0 else ""
    tail = "…" if end < len(text) else ""
    m = re.search(re.escape(q), s, re.IGNORECASE)
    if not m:
        return head + esc(s) + tail
    return (
        head + esc(s[: m.start()])
        + "<mark>" + esc(s[m.start(): m.end()]) + "</mark>"
        + esc(s[m.end():]) + tail
    )


def highlight(text: str, q: str) -> str:
    if not q:
        return esc(text)
    parts = re.split(re.escape(q), text, flags=re.IGNORECASE)
    out = [esc(parts[0])]
    for p in parts[1:]:
        out.append("<mark>" + esc(q) + "</mark>" + esc(p))
    return "".join(out)


def diff_lines(old: str, new: str) -> str:
    """줄 단위 diff → ins/del 마크 HTML."""
    o = (old or "").split("\n")
    n = (new or "").split("\n")
    sm = SequenceMatcher(None, o, n, autojunk=False)
    rows: list[str] = []
    for op, a1, a2, b1, b2 in sm.get_opcodes():
        if op == "equal":
            for ln in o[a1:a2]:
                rows.append(f'<div class="dl dl-eq">{esc(ln) or "&nbsp;"}</div>')
        else:
            if op in ("replace", "delete"):
                for ln in o[a1:a2]:
                    rows.append(f'<div class="dl dl-del"><span>-</span>{esc(ln) or "&nbsp;"}</div>')
            if op in ("replace", "insert"):
                for ln in n[b1:b2]:
                    rows.append(f'<div class="dl dl-ins"><span>+</span>{esc(ln) or "&nbsp;"}</div>')
    return "".join(rows)


def autolink(text: str) -> str:
    """코멘트용: 이스케이프 → 줄바꿈 <br> → URL 링크."""
    s = esc(text or "")
    s = _URL.sub(lambda m: f'<a href="{m.group(1)}" target="_blank" rel="nofollow">{m.group(1)}</a>', s)
    return s.replace("\n", "<br>")


def human_size(n: int) -> str:
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{n / 1024:.1f} KB"
    return f"{n / 1024 / 1024:.1f} MB"


def ago(dt: datetime, now: datetime | None = None) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    now = now or datetime.now(timezone.utc)
    sec = (now - dt).total_seconds()
    if sec < 45:
        return "방금"
    if sec < 3600:
        return f"{int(sec // 60)}분 전"
    if sec < 86400:
        return f"{int(sec // 3600)}시간 전"
    if sec < 86400 * 7:
        return f"{int(sec // 86400)}일 전"
    return dt.strftime("%Y.%m.%d")


def avatar_color(name: str) -> str:
    return _AVATAR_COLORS[sum(ord(c) for c in (name or "?")) % len(_AVATAR_COLORS)]


def avatar_initial(name: str) -> str:
    return (name or "?").strip()[:1] or "?"
