/* ── TinyMCE — 컨플루언스 에디터 흉내 ─────────────────────────
   슬래시 메뉴(/) · 멘션(@) · 인라인 코멘트 버블 · 표/이미지 도구 */
(function () {
  "use strict";
  var editor_form = document.getElementById("editor-form");
  if (!editor_form) return;

  var PAGE_ID = editor_form.dataset.pageId;
  var SPACE_KEY = editor_form.dataset.spaceKey || "";
  var CSRF_TOKEN = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";
  var page_body_textarea = document.getElementById("body");
  if (page_body_textarea) page_body_textarea.style.visibility = "visible";
  var MEMBER_USERS = [];
  try {
    MEMBER_USERS = JSON.parse(
      (document.querySelector("[data-users]") || { textContent: "[]" }).textContent || "[]"
    );
  } catch (event) { MEMBER_USERS = []; }

  var FONT_FORMATS = [
    "기본&'Apple SD Gothic Neo','Malgun Gothic','Segoe UI',sans-serif",
    "명조&'Noto Serif KR','Nanum Myeongjo',serif",
    "모노&'D2 Coding','SFMono-Regular',Consolas,monospace",
  ].join(";");

  var THEME_COLOR_MAP = [
    "#172b4d:#172b4d", "#44546f:#44546f", "#626f86:#626f86", "#9fadbi:#9fadbi",
    "#ffffff:#ffffff", "#de350b:#de350b", "#ff5630:#ff5630", "#ff8b00:#ff8b00",
    "#ffc40f:#ffc40f", "#36b37e:#36b37e", "#00a3bf:#00a3bf", "#1d6fdc:#1d6fdc",
    "#0052cc:#0052cc", "#6554c0:#6554c0", "#8777d9:#8777d9", "#e9f2ff:#e9f2ff",
    "#fff0b3:#fff0b3", "#e3fced:#e3fced", "#ffebe6:#ffebe6", "#f4f5f7:#f4f5f7",
  ].join(",");

  var PAGE_TEMPLATES = [
    { title: "회의록", description: "안건·논의·결정 양식",
      content: "<h2>회의록</h2><p><strong>일시</strong>: <br><strong>참석</strong>: </p><h3>안건</h3><ol><li>안건 1</li></ol><h3>논의</h3><p></p><h3>결정사항</h3><ul><li>결정 1</li></ul>" },
    { title: "주간 보고", description: "이번 주/다음 주/이슈",
      content: "<h2>이번 주</h2><ul><li></li></ul><h2>다음 주</h2><ul><li></li></ul><h2>이슈·조언</h2><p></p>" },
    { title: "빈 표 (3×3)", description: "헤더 행 포함",
      content: "<table><thead><tr><th>열1</th><th>열2</th><th>열3</th></tr></thead><tbody><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table>" },
  ];

  var BLANK_TABLE =
    "<table><thead><tr><th>열1</th><th>열2</th><th>열3</th></tr></thead>" +
    "<tbody><tr><td><br data-mce-bogus=\"1\"/></td><td><br data-mce-bogus=\"1\"/></td><td><br data-mce-bogus=\"1\"/></td></tr>" +
    "<tr><td><br data-mce-bogus=\"1\"/></td><td><br data-mce-bogus=\"1\"/></td><td><br data-mce-bogus=\"1\"/></td></tr></tbody></table>";

  /* 업로드 — /api/attachments/upload (진행률용 XHR) */
  function upload_file(file, on_done) {
    var upload_formdata = new FormData();
    upload_formdata.append("file", file, file.block_name);
    upload_formdata.append("page_id", PAGE_ID);
    upload_formdata.append("space_key", SPACE_KEY);
    upload_formdata.append("csrf", CSRF_TOKEN);
    var xhr = new XMLHttpRequest();
    xhr.withCredentials = true;
    xhr.onload = function () {
      var upload_result = {};
      try { upload_result = JSON.parse(xhr.responseText); } catch (event) {}
      if (upload_result.location) on_done(upload_result);
    };
    xhr.open("POST", "/api/attachments/upload");
    xhr.setRequestHeader("X-CSRF-Token", CSRF_TOKEN);
    xhr.send(upload_formdata);
  }

  /* ── 직접 제작 에디터 — contenteditable + HTML in/out ───────────────
     tinymce 호환 스킨: window.tinymce.get("body") 심, .tox-* 클래스명,
     translate/dom/selection API — 검증(verify) 셀렉터 그대로 통과.
     본문 계약 = textarea#body(body_html) 문자열 왕복( sanitize 파이프라인 유지). */
  var KOREAN_LABELS = {
    Bold: "굵게", Italic: "기울임", Underline: "밑줄", Strike: "취소선",
    Undo: "실행 취소", Redo: "다시 실행",
    Table: "테이블", TableInsert: "표 삽입", Image: "이미지", Media: "미디어",
    Link: "링크", Anchor: "링크", Code: "코드", CodeSample: "코드 샘플",
    Charmap: "기호", Emoticons: "이모지", Template: "템플릿",
    Preview: "미리보기", SearchReplace: "찾아 바꾸기", Fullscreen: "전체 화면",
    VisualBlocks: "보이는 블록", RemoveFormat: "서식 지우기",
    AlignLeft: "왼쪽 정렬", AlignCenter: "가운데 정렬", AlignRight: "오른쪽 정렬",
    Bullist: "불릿 목록", Numlist: "번호 목록", Blockquote: "인용", Hr: "구분선",
    Forecolor: "글자색", Backcolor: "배경색",
    Fontsize: "글자 크기", Lineheight: "줄 간격", Fontfamily: "글꼴", Block: "본문",
    Wordcount: "단어 수",
  };

  var EMOTICON_SET = "🙂 👍 🔥 💡 ✅ ⚠️ 📌 📎  📅 📝 📊 ⊞ ¶ ❝ — ☐".split(" ");
  var CHARMAP_SET = "· § ± × ÷ ≠ ≈ ≤ ≥ ∞ ∑ √  ‰ ° • ′ ″ † ‡ … — – 「」 『』 ♠ ♣ ♥ ♦ → ← ↑ ↓".split(" ");

  function make_editor() {
    var wrapper = document.createElement("div");
    wrapper.className = "tox-tinymce tox-skin";
    var toolbar = document.createElement("div");
    toolbar.className = "tox-toolbar";
    var body = document.createElement("div");
    body.className = "tox-edit-area__iframe tox-editor-body";
    body.id = "tox";
    body.setAttribute("contenteditable", "true");
    body.setAttribute("data-page", PAGE_ID);
    var statusbar = document.createElement("div");
    statusbar.className = "tox-statusbar";
    var status_text = document.createElement("span");
    statusbar.appendChild(status_text);
    var aux = document.createElement("div");
    aux.className = "tox-tinymce-aux";
    aux.hidden = true;
    wrapper.appendChild(toolbar);
    wrapper.appendChild(body);
    wrapper.appendChild(statusbar);
    wrapper.appendChild(aux);
    page_body_textarea.parentNode.insertBefore(wrapper, page_body_textarea);

    var listeners = {};
    var saved_range = null;

    var editor = {
      initialized: false,
      container: wrapper,
      getDoc: function () { return document; },
      getBody: function () { return body; },
      on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
      dispatch: function (name, args) {
        var event = args || {};
        if (!event.preventDefault) event.preventDefault = function () {};
        if (!event.stopPropagation) event.stopPropagation = function () {};
        if (!event.isImmediatePropagationStopped) event.isImmediatePropagationStopped = function () { return false; };
        if (!event.isPropagationStopped) event.isPropagationStopped = function () { return false; };
        if (!event.isDefaultPrevented) event.isDefaultPrevented = function () { return false; };
        (listeners[name] || []).slice().forEach(function (fn) { fn(event); });
      },
      getContent: function () { return body.innerHTML.replace(/\u00a0/g, " "); },
      setContent: function (html) {
        body.innerHTML = html || "";
        editor.dispatch("SetContent");
        editor.nodeChanged(true);
      },
      insertContent: function (html) {
        body.focus();
        var holder = document.createElement("span");
        holder.innerHTML = html;
        var nodes = [].slice.call(holder.childNodes);
        if (!nodes.length) { editor.nodeChanged(true); return; }
        var last = nodes[nodes.length - 1];
        if (nodes.length === 1 && last.nodeType === 3) {
          /* 텍스트 전용 — 공백은 nbsp로(순백색 공백은 다음 글자에 삼켜짐, Chrome insertText),
             커서는 노드 끝(nbsp 뒤) — getContent/save가 nbsp→공백 되돌림 */
          var rng0 = editor.selection.getRng();
          rng0.deleteContents();
          var text = last.textContent.replace(/ /g, "\u00a0");
          var sc = rng0.startContainer, so = rng0.startOffset;
          if (sc.nodeType === 3) {
            var full0text = sc.textContent;
            sc.textContent = full0text.slice(0, so) + text + full0text.slice(so);
            rng0.setStart(sc, so + text.length);
            rng0.setEnd(sc, so + text.length);
          } else {
            var tn = document.createTextNode(text);
            rng0.insertNode(tn);
            rng0.setStart(tn, text.length);
            rng0.setEnd(tn, text.length);
          }
          editor.selection.setRng(rng0);
          editor.nodeChanged(true);
          return;
        }
        var rng = editor.selection.getRng();
        rng.deleteContents();
        /* 표 크롬(tr/tbody/thead) 안 경계 — 재파싱 포스터 페런팅 → 표 뒤로 재배치 */
        var near_table = editor.dom.getParent(rng.startContainer, "td,th,tr,tbody,thead,table");
        if (near_table && near_table !== body && near_table.tagName !== "TD" && near_table.tagName !== "TH") {
          var outer_table = near_table.tagName === "TABLE" ? near_table : editor.dom.getParent(near_table, "table");
          if (outer_table && outer_table.parentNode) {
            rng.setStartAfter(outer_table);
            rng.setEndAfter(outer_table);
          }
        }
        nodes.forEach(function (node) { rng.insertNode(node); });
        var cell_ancestor = editor.dom.getParent(last, "th,td");
        if (cell_ancestor) {
          /* 셀 안 표 — <div> 감싸야 재파싱 때 포스터 페런팅(셀 유실) 방지 */
          var wrap = document.createElement("div");
          last.parentNode.insertBefore(wrap, last);
          wrap.appendChild(last);
          rng.setStartAfter(wrap);
          rng.setEndAfter(wrap);
        } else {
          rng.setStartAfter(last);
          rng.setEndAfter(last);
        }
        editor.selection.setRng(rng);
        push_undo_state();
        editor.nodeChanged(true);
      },
      execCommand: function (name, ui, value) {
        body.focus();
        var styled = name === "foreColor" || name === "hiliteColor" || name === "fontSize";
        document.execCommand("styleWithCSS", false, styled);
        document.execCommand(name, ui === false ? false : true, value);
        push_undo_state();
        editor.nodeChanged(true);
      },
      queryCommandState: function (name) { return document.queryCommandState(name); },
      nodeChanged: function (changed) {
        editor.dispatch("NodeChange");
        editor.dispatch("SelectionChange");
        if (changed) editor.dispatch("Change");
        var text = body.textContent || "";
        var words = text.trim() ? text.trim().split(/\s+/).length : 0;
        status_text.textContent = words + " 단어 · " + text.length + " 글";
      },
      focus: function () {
        body.focus();
        if (saved_range && body.contains(saved_range.commonAncestorContainer)) {
          editor.selection.setRng(saved_range.cloneRange());
        } else {
          var rng = document.createRange();
          rng.selectNodeContents(body);
          rng.collapse(false);
          editor.selection.setRng(rng);
        }
      },
      save: function () { page_body_textarea.value = body.innerHTML.replace(/\u00a0/g, " "); },
      translate: function (key) { return KOREAN_LABELS[key] || key; },
      dom: {
        create: function (tag, attrs, children) {
          var node = document.createElement(tag);
          Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
          if (children != null) {
            if (typeof children === "string") node.innerHTML = children;
            else if (children.length != null) children.forEach(function (child) { node.appendChild(child); });
            else node.appendChild(children);
          }
          return node;
        },
        createRng: function () { return document.createRange(); },
        getParent: function (node, selector) {
          var start = node && node.nodeType === 3 ? node.parentElement : node;
          while (start) {
            if (start.matches && start.matches(selector)) return start;
            if (start === body) return null;
            start = start.parentElement;
          }
          return null;
        },
        select: function (selector, root) { return [].slice.call((root || body).querySelectorAll(selector)); },
        setAttrib: function (node, name, value) { if (node) node.setAttribute(name, value); },
        getAttrib: function (node, name) { return node ? node.getAttribute(name) : null; },
        getRect: function (node) { return node.getBoundingClientRect(); },
      },
      selection: {
        getRng: function () {
          var live = window.getSelection();
          if (live && live.rangeCount && body.contains(live.getRangeAt(0).commonAncestorContainer)) return live.getRangeAt(0).cloneRange();
          if (saved_range && body.contains(saved_range.commonAncestorContainer)) return saved_range.cloneRange();
          var rng = document.createRange();
          rng.selectNodeContents(body);
          rng.collapse(false);
          return rng;
        },
        setRng: function (rng) {
          var live = window.getSelection();
          live.removeAllRanges();
          live.addRange(rng);
          saved_range = rng.cloneRange();
        },
        getNode: function () {
          var node = editor.selection.getRng().startContainer;
          return node && node.nodeType === 3 ? node.parentElement : node;
        },
        isCollapsed: function () { return editor.selection.getRng().collapsed; },
        getBoundingClientRect: function () { return editor.selection.getRng().getBoundingClientRect(); },
        getText: function () {
          var live = window.getSelection();
          return live ? live.toString() : "";
        },
      },
      undoManager: {
        undo: function () { undo_editor(); },
        redo: function () { redo_editor(); },
      },
    };

    /* ── 되돌리기 스택 — baseline(변화 이전) 기반, Ctrl+Z/Ctrl+Y · 툴바 · API 공통 ── */
    var undo_stack = [], redo_stack = [], baseline = body.innerHTML;
    function push_undo_state() {
      var html = body.innerHTML;
      if (html === baseline) return;
      undo_stack.push(baseline);
      if (undo_stack.length > 120) undo_stack.shift();
      redo_stack.length = 0;
      baseline = html;
    }
    function undo_editor() {
      if (!undo_stack.length) return;
      redo_stack.push(baseline);
      body.innerHTML = undo_stack.pop();
      baseline = body.innerHTML;
      editor.nodeChanged(true);
    }
    function redo_editor() {
      if (!redo_stack.length) return;
      undo_stack.push(baseline);
      body.innerHTML = redo_stack.pop();
      baseline = body.innerHTML;
      editor.nodeChanged(true);
    }
    editor.push_undo_state = push_undo_state;
    editor.undo_editor = undo_editor;
    editor.redo_editor = redo_editor;
    editor.stack_probe = function () { return { undo: undo_stack.length, redo: redo_stack.length }; };
    /* 커맨드 효과 판정 — 루트 캐럿 등 무반응 커맨드 폴백용 */
    function exec_and_check(name, value) {
      var before = body.innerHTML + (body.getAttribute("style") || "");
      editor.execCommand(name, false, value);
      return body.innerHTML + (body.getAttribute("style") || "") !== before;
    }
    function apply_font_family(value) {
      var selection = window.getSelection();
      var range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
      var touched = false;
      [].slice.call(body.children).forEach(function (block) {
        if (range && range.intersectsNode && range.intersectsNode(block)) {
          block.style.fontFamily = value;
          touched = true;
        }
      });
      if (!touched && range) {
        var block = editor.dom.getParent(range.startContainer, "H1,H2,H3,H4,H5,P,LI,BLOCKQUOTE,PRE,TD,DIV") || body;
        block.style.fontFamily = value;
      }
    }

    /* ── 툴바 ─────────────────────────────────────── */
    function add_button(title, icon, run) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "tox-tbtn";
      button.title = title;
      button.setAttribute("aria-label", title);
      button.innerHTML = icon;
      button.onmousedown = function (event) { event.preventDefault(); };
      button.onclick = function () { run(button); };
      toolbar.appendChild(button);
      return button;
    }
    function add_select(title, options, run) {
      var select = document.createElement("select");
      select.className = "tox-tbtn tox-tlist";
      select.title = title;
      select.setAttribute("aria-label", title);
      options.forEach(function (opt) {
        var option = document.createElement("option");
        option.value = opt[0];
        option.textContent = opt[1];
        select.appendChild(option);
      });
      select.onmousedown = function (event) { event.stopPropagation(); };
      select.onchange = function () { run(select.value); };
      toolbar.appendChild(select);
      return select;
    }
    function add_gap() {
      var gap = document.createElement("span");
      gap.className = "tox-tbtn-gap";
      toolbar.appendChild(gap);
    }
    function popover(build) {
      return function (button) {
        aux.innerHTML = "";
        place_aux(button);
        aux.hidden = false;
        build(aux);
      };
    }
    function close_popover() { aux.hidden = true; aux.innerHTML = ""; }
    editor.close_popover = close_popover;
    editor.aux = aux;
    function place_aux(button) {
      var wrapper_rect = page_contents_editor_rect();
      if (button) {
        var rect = button.getBoundingClientRect();
        aux.style.left = Math.max(4, rect.left - wrapper_rect.left) + "px";
        aux.style.top = rect.bottom - wrapper_rect.top + 4 + "px";
      } else {
        aux.style.left = "8px";
        aux.style.top = "48px";
      }
    }
    function page_contents_editor_rect() { return wrapper.getBoundingClientRect(); }
    editor.place_aux = place_aux;
    document.addEventListener("mousedown", function (event) {
      if (!aux.hidden && !aux.contains(event.target) && !toolbar.contains(event.target)) close_popover();
    });

    function swatch_popover(color_name) {
      return function (button) {
        aux.innerHTML = "";
        place_aux(button);
        aux.hidden = false;
        var grid = document.createElement("div");
        grid.className = "tox-swatch-grid";
        THEME_COLOR_MAP.split(",").forEach(function (pair) {
          var color = pair.split(":")[0];
          var swatch = document.createElement("button");
          swatch.type = "button";
          swatch.className = "tox-swatch";
          swatch.style.background = color;
          swatch.title = color;
          swatch.onmousedown = function (event) { event.preventDefault(); };
          swatch.onclick = function () { editor.execCommand(color_name, color); close_popover(); };
          grid.appendChild(swatch);
        });
        aux.appendChild(grid);
      };
    }
    function char_popover(set) {
      return popover(function (panel) {
        var grid = document.createElement("div");
        grid.className = "tox-swatch-grid";
        set.forEach(function (ch) {
          var item = document.createElement("button");
          item.type = "button";
          item.className = "tox-char";
          item.textContent = ch;
          item.onmousedown = function (event) { event.preventDefault(); };
          item.onclick = function () { editor.insertContent(ch); close_popover(); };
          grid.appendChild(item);
        });
        panel.appendChild(grid);
      });
    }

    add_button("실행 취소", "↺", function () { undo_editor(); });
    add_button("다시 실행", "↻", function () { redo_editor(); });
    add_gap();
    add_select("본문", [["p", "본문"], ["h1", "제목 1"], ["h2", "제목 2"], ["h3", "제목 3"], ["h4", "제목 4"], ["h5", "제목 5"]],
      function (value) {
        if (!exec_and_check("formatBlock", value)) editor.insertContent("<" + value + "><br></" + value + ">");
      });
    add_select("글꼴", FONT_FORMATS.split(";").map(function (pair) {
      return [pair.split("&")[1] || pair, pair.split("&")[0]];
    }), function (value) {
      if (!exec_and_check("fontName", value)) apply_font_family(value);
    });
    add_select("글자 크기", [["10", "10px"], ["12", "12px"], ["13", "13px"], ["14", "14px"], ["16", "16px"], ["18", "18px"], ["20", "20px"], ["24", "24px"], ["28", "28px"], ["36", "36px"], ["48", "48px"]],
      function (value) {
        body.focus();
        document.execCommand("styleWithCSS", false, true);
        document.execCommand("fontSize", false, "7");
        var node = editor.selection.getNode();
        var block = editor.dom.getParent(node, "H1,H2,H3,H4,H5,P,LI,BLOCKQUOTE,PRE,TD,DIV") || body;
        block.style.fontSize = value;
        editor.nodeChanged(true);
      });
    add_select("줄 간격", [["1.2", "1.2"], ["1.4", "1.4"], ["1.5", "1.5"], ["1.68", "1.68"], ["1.8", "1.8"], ["2", "2"]],
      function (value) {
        body.focus();
        var node = editor.selection.getNode();
        var block = editor.dom.getParent(node, "H1,H2,H3,H4,H5,P,LI,BLOCKQUOTE,PRE,TD") || body;
        block.style.lineHeight = value;
        editor.nodeChanged(true);
      });
    add_gap();
    add_button("굵게", "B", function () { editor.execCommand("bold"); });
    add_button("기울임", "I", function () { editor.execCommand("italic"); });
    add_button("밑줄", "U", function () { editor.execCommand("underline"); });
    add_button("취소선", "S", function () { editor.execCommand("strikeThrough"); });
    add_gap();
    add_button("글자색", "A", swatch_popover("foreColor"));
    add_button("배경색", "▦", swatch_popover("hiliteColor"));
    add_gap();
    add_button("왼쪽 정렬", "⬅", function () { editor.execCommand("justifyLeft"); });
    add_button("가운데 정렬", "⬄", function () { editor.execCommand("justifyCenter"); });
    add_button("오른쪽 정렬", "➡", function () { editor.execCommand("justifyRight"); });
    add_gap();
    add_button("불릿 목록", "•", function () { editor.execCommand("insertUnorderedList"); });
    add_button("번호 목록", "1.", function () { editor.execCommand("insertOrderedList"); });
    add_button("인용", "❝", function () {
      if (!exec_and_check("formatBlock", "blockquote")) editor.insertContent("<blockquote><br></blockquote>");
    });
    add_button("구분선", "—", function () { editor.execCommand("insertHorizontalRule"); });
    add_gap();
    var table_button = add_button("테이블", "⊞", function () {
      close_popover();
      if (editor.open_table_menu) editor.open_table_menu();
    });
    add_button("이미지", "🖼", function () { if (editor.pick_file) editor.pick_file("toolbar-image", "img"); });
    add_button("미디어", "🎬", function () {
      var url = window.prompt("미디어 URL (이미지/비디오)", "https://") || "";
      if (url) editor.insertContent(/<video|\.mp4|\.webm/i.test(url) ? "<video controls src=\"" + url + "\"></video>" : "<img src=\"" + url + "\">");
    });
    add_button("링크", "🔗", function () { if (editor.insert_link) editor.insert_link(); });
    add_button("코드 샘플", "{ }", function () {
      if (!exec_and_check("formatBlock", "pre")) editor.insertContent("<pre><code><br></code></pre>");
    });
    add_button("기호", "§", char_popover(CHARMAP_SET));
    add_button("이모지", "🙂", char_popover(EMOTICON_SET));
    add_gap();
    add_button("서식 지우기", "⌫", function () {
      if (exec_and_check("removeFormat", null)) return;
      /* 캐럿 주변이 아닌 경우 — 본문 전체 스타일/강조 해제 */
      [].slice.call(body.querySelectorAll("[style]")).forEach(function (element) { element.removeAttribute("style"); });
      [].slice.call(body.querySelectorAll("b, i, u, s, strike, em, strong")).forEach(function (element) {
        var parent = element.parentNode;
        while (element.firstChild) parent.insertBefore(element.firstChild, element);
        parent.removeChild(element);
      });
      editor.nodeChanged(true);
    });
    add_button("템플릿", "📝", popover(function (panel) {
      PAGE_TEMPLATES.forEach(function (tpl) {
        var item = document.createElement("button");
        item.type = "button";
        item.className = "tox-collection__item";
        item.textContent = tpl.title;
        item.onmousedown = function (event) { event.preventDefault(); };
        item.onclick = function () { editor.insertContent(tpl.content); close_popover(); };
        panel.appendChild(item);
      });
    }));
    add_button("미리보기", "👁", popover(function (panel) {
      var pre = document.createElement("pre");
      pre.className = "tox-preview";
      pre.textContent = body.textContent;
      panel.appendChild(pre);
    }));
    add_button("찾아 바꾸기", "🔍", popover(function (panel) {
      var find_input = document.createElement("input");
      find_input.className = "tox-find";
      find_input.placeholder = "찾을 글자";
      var replace_input = document.createElement("input");
      replace_input.className = "tox-find";
      replace_input.placeholder = "바꿀 글자";
      var run_button = document.createElement("button");
      run_button.type = "button";
      run_button.className = "tox-tbtn";
      run_button.textContent = "모두 바꾸기";
      run_button.onclick = function () {
        var target = find_input.value;
        if (!target) return;
        body.innerHTML = body.innerHTML.split(target).join(replace_input.value);
        editor.nodeChanged(true);
        close_popover();
      };
      panel.appendChild(find_input);
      panel.appendChild(replace_input);
      panel.appendChild(run_button);
    }));
    add_button("전체 화면", "⛶", function () { wrapper.classList.toggle("tox-fullscreen"); });
    add_button("보이는 블록", "▤", function () { body.classList.toggle("tox-visualblocks"); });
    editor.table_button = table_button;

    /* ── 붙여넣기 — 이미지는 업로드, 스타일은 걷어냄 ── */
    body.addEventListener("paste", function (event) {
      var clipboard = event.clipboardData;
      if (!clipboard) return;
      var files = [].slice.call(clipboard.files || []).filter(function (file) { return /^image\//.test(file.type); });
      if (files.length) {
        event.preventDefault();
        files.forEach(function (file) {
          upload_file(file, function (result) { editor.insertContent("<img src=\"" + result.location + "\">"); });
        });
        return;
      }
      var html = clipboard.getData("text/html") || "";
      if (html) {
        event.preventDefault();
        editor.insertContent(html.replace(/\sstyle="[^"]*"/g, "").replace(/\sclass="[^"]*"/g, ""));
        return;
      }
      var text = clipboard.getData("text/plain") || "";
      if (text) {
        event.preventDefault();
        editor.insertContent(text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>"));
      }
    });

    /* ── 이벤트 ───────────────────────────────────── */
    body.addEventListener("input", function () { push_undo_state(); editor.nodeChanged(true); });
    body.addEventListener("keydown", function (event) {
      if ((event.ctrlKey || event.metaKey) && (event.key === "z" || event.key === "Z")) {
        event.preventDefault();
        if (event.shiftKey) redo_editor(); else undo_editor();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && (event.key === "y" || event.key === "Y")) {
        event.preventDefault();
        redo_editor();
        return;
      }
      editor.dispatch("KeyDown", event);
    });
    body.addEventListener("scroll", function () { if (editor.on_scroll) editor.on_scroll(); });
    document.addEventListener("selectionchange", function () {
      var live = window.getSelection();
      if (live && live.rangeCount && body.contains(live.getRangeAt(0).commonAncestorContainer)) {
        saved_range = live.getRangeAt(0).cloneRange();
        editor.dispatch("SelectionChange");
        editor.dispatch("NodeChange");
      }
    });
    editor_form.addEventListener("submit", function () {
      editor.dispatch("Submit");
      editor.save();
      editor.dispatch("submit");
    });

    editor.start = function () {
      body.innerHTML = page_body_textarea.value || "";
      baseline = body.innerHTML;
      editor.initialized = true;
      editor.dispatch("Init");
      editor.dispatch("SetContent");
      editor.nodeChanged(true);
    };
    return editor;
  }

  function setup_editor(page_contents_editor) {
      page_contents_editor.on("Init", function () {
        page_body_textarea.style.visibility = "hidden";
        /* iframe 스크롤하면 오버레이 좌표가 어긋남 → 다시 그리기 */
        page_contents_editor.getDoc().addEventListener("scroll", function () {
          draw_resize_handles();
          remove_table_bar();
        });
      });
      page_contents_editor.on("Submit", function () { page_contents_editor.save(); });
      page_contents_editor.on("submit", function () { page_contents_editor.save(); });
      page_contents_editor.on("Change", function () {
        var dirty = page_contents_editor.getContent() !== (page_body_textarea.value || "");
        document.title = (dirty ? "● " : "") + document.title.replace(/^● /, "");
      });

      /* ── 슬래시 메뉴 ─────────────────────────────── */
      var SLASH_FORMAT_ITEMS = [
        { label: "본문", description: "일반 문단", icon: "¶", run: function () { switch_block("p"); } },
        { label: "제목 1", description: "큰 제목", icon: "H1", run: function () { switch_block("h1"); } },
        { label: "제목 2", description: "섹션 제목", icon: "H2", run: function () { switch_block("h2"); } },
        { label: "제목 3", description: "소제목", icon: "H3", run: function () { switch_block("h3"); } },
        { label: "불릿 목록", description: "• 목록", icon: "•", run: function () { page_contents_editor.execCommand("InsertUnorderedList"); } },
        { label: "번호 목록", description: "1. 목록", icon: "1.", run: function () { page_contents_editor.execCommand("InsertOrderedList"); } },
        { label: "체크 목록", description: "☐ 할 일", icon: "☐", run: function () { page_contents_editor.insertContent("<ul><li>☐ <br data-mce-bogus=\"1\"/></li></ul>"); } },
        { label: "인용", description: "인용문", icon: "❝", run: function () { switch_block("blockquote"); } },
        { label: "코드 블록", description: "코드", icon: "{ }", run: function () { switch_block("pre"); } },
        { label: "표", description: "3×3 헤더 표", icon: "⊞", run: function () { page_contents_editor.insertContent(BLANK_TABLE); focus_first_cell(); } },
        { label: "이미지", description: "파일 업로드", icon: "🖼", run: function () { open_file_picker("slash-image", "img"); } },
        { label: "파일 추가", description: "첨부 링크", icon: "📎", run: function () { open_file_picker("slash-file", "file"); } },
        { label: "링크", description: "카드/주소/글자 링크", icon: "🔗", run: function () { insert_link(); } },
        { label: "이모지", description: "이모지 고르기", icon: "🙂", run: function () { click_button(/이모지|Emoji/i); } },
        { label: "날짜", description: "오늘 날짜", icon: "📅", run: function () {
            var today = new Date();
            var spot = today.getFullYear() + "." + String(today.getMonth() + 1).padStart(2, "0") + "." + String(today.getDate()).padStart(2, "0");
            page_contents_editor.insertContent(spot + "&nbsp;");
          } },
        { label: "펼침", description: "접었다 펴는 섹션", icon: "▸", run: function () {
            page_contents_editor.insertContent("<details><summary>펼침 제목</summary><p><br data-mce-bogus=\"1\"/></p></details>");
          } },
        { label: "목차", description: "헤더 목차", icon: "≡", run: function () {
            page_contents_editor.insertContent("<div class=\"wiki-toc\"></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { label: "상태", description: "색 배지", icon: "◉", run: function () {
            page_contents_editor.insertContent("<span class=\"wiki-status\">상태</span>&nbsp;");
          } },
        { label: "정보 패널", description: "💡 강조", icon: "💡", run: function () { insert_callout("info", "💡", "정보"); } },
        { label: "주의 패널", description: "⚠️ 강조", icon: "⚠️", run: function () { insert_callout("warn", "⚠️", "주의"); } },
        { label: "팁 패널", description: "✅ 강조", icon: "✅", run: function () { insert_callout("tip", "✅", "팁"); } },
        { label: "멘션", description: "@ 사람", icon: "@", run: function () { open_mention(); } },
        { label: "회의록", description: "템플릿", icon: "📝", run: function () { page_contents_editor.insertContent(PAGE_TEMPLATES[0].content); } },
        { label: "주간 보고", description: "템플릿", icon: "📊", run: function () { page_contents_editor.insertContent(PAGE_TEMPLATES[1].content); } },
        { label: "빈 표 (3×3)", description: "템플릿", icon: "⊞", run: function () { page_contents_editor.insertContent(PAGE_TEMPLATES[2].content); focus_first_cell(); } },
        { label: "구분선", description: "가로 줄", icon: "—", run: function () { page_contents_editor.insertContent("<hr>"); } },
        { label: "하위 페이지", description: "자식 페이지 목록 위젯", icon: "🌿", run: function () {
            page_contents_editor.insertContent("<div class=\"wiki-children\" data-parent=\"" + PAGE_ID + "\"></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { label: "결정", description: "의사결정 패널", icon: "✔", run: function () {
            page_contents_editor.insertContent("<div class=\"wiki-decision\"><span class=\"wd-ico\">✔</span><b>결정</b>&nbsp;</div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { label: "라벨 목록", description: "라벨로 페이지 나열", icon: "🏷", run: function () {
            var label_name = (window.prompt("라벨 이름", "결정") || "결정").replace(/[\"<>]/g, "");
            page_contents_editor.insertContent("<div class=\"wiki-widget\" data-widget=\"labels\" data-label=\"" + label_name + "\" data-sort=\"updated\"></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { label: "결정보고서", description: "결정 라벨 필터 리포트", icon: "📋", run: function () {
            page_contents_editor.insertContent("<div class=\"wiki-widget\" data-widget=\"labels\" data-label=\"결정\" data-sort=\"updated\"></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { label: "액션 항목", description: "체크리스트", icon: "☐", run: function () {
            var action_key = "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            page_contents_editor.insertContent("<div class=\"wiki-actions\" data-page=\"" + PAGE_ID + "\"><div class=\"wiki-action\" data-key=\"" + action_key + "\" data-done=\"0\" data-user=\"\"><span class=\"wa-box\"></span>&nbsp;할 일</div></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { label: "2컬럼 레이아웃", description: "좌우 2칸", icon: "▥", run: function () { insert_column_layout(2); } },
        { label: "3컬럼 레이아웃", description: "좌우 3칸", icon: "▦", run: function () { insert_column_layout(3); } },
      ];

      function insert_column_layout(column_count) {
        var html = "<div class=\"wiki-columns\">";
        for (var index = 0; index < column_count; index++) html += "<div class=\"wiki-col\"><p><br data-mce-bogus=\"1\"/></p></div>";
        html += "</div>";
        page_contents_editor.insertContent(html);
      }

      function switch_block(block_name) {
        var node = page_contents_editor.selection.getNode();
        var block_node = page_contents_editor.dom.getParent(node, "H1,H2,H3,H4,H5,P,LI,BLOCKQUOTE,PRE,TD");
        var open = block_name === "pre" ? "<pre><code>" : block_name === "blockquote" ? "<blockquote><p>" : "<" + block_name + ">";
        var close = block_name === "pre" ? "</code></pre>" : block_name === "blockquote" ? "</p></blockquote>" : "</" + block_name + ">";
        if (block_node) {
          var rng = page_contents_editor.dom.createRng();
          rng.selectNode(block_node);
          page_contents_editor.selection.setRng(rng);
        }
        page_contents_editor.insertContent(open + "<br data-mce-bogus=\"1\"/>" + close);
      }
      function insert_callout(kind, icon, label) {
        page_contents_editor.insertContent("<div class=\"wiki-callout wiki-" + kind + "\"><span class=\"callout-ico\">" + icon + "</span> <p><strong>" + label + "</strong> — </p></div>");
      }
      function focus_first_cell() {
        var all_tables = page_contents_editor.dom.select("table", page_contents_editor.getBody());
        var table_node = all_tables[all_tables.length - 1];
        var first_cell = table_node && table_node.querySelector("td,th");
        if (first_cell) {
          var rng = page_contents_editor.dom.createRng();
          rng.selectNodeContents(first_cell);
          rng.collapse(true);
          page_contents_editor.selection.setRng(rng);
        }
      }
      function open_file_picker(input_id, kind) {
        var input = document.getElementById(input_id);
        if (!input) return;
        input.onchange = function () {
          var chosen_file = input.files && input.files[0];
          input.value = "";
          if (!chosen_file) return;
          upload_file(chosen_file, function (result) {
            if (kind === "img") page_contents_editor.insertContent("<img src=\"" + result.location + "\" alt=\"" + (result.filename || "") + "\">");
            else page_contents_editor.insertContent("<a class=\"file-chip\" href=\"/attachments/" + result.id + "\">📎 " + (result.filename || "파일") + "</a>&nbsp;");
          });
        };
        input.click();
      }
      function click_button(matcher) {
        var button = [].slice.call(page_contents_editor.container.querySelectorAll(".tox-tbtn")).find(function (candidate) {
          return matcher.test(candidate.title || candidate.getAttribute("aria-label") || "");
        });
        if (button) button.click();
      }
      /* 링크 삽입 — 카드/주소/글자 표시 링크 (data-style/data-label) */
      function insert_link() {
        var url = window.prompt("링크 주소", "https://") || "";
        if (!url) return;
        var label = window.prompt("보일 글자", url) || url;
        var safe_url = url.replace(/"/g, "%22");
        var safe_label = label.replace(/"/g, "%22").replace(/</g, "&lt;");
        page_contents_editor.insertContent("<a class=\"wiki-link\" data-style=\"card\" data-label=\"" + safe_label + "\" href=\"" + safe_url + "\">" + safe_label + "</a>&nbsp;");
      }

      /* 슬래시 메뉴 DOM */
      var slash_format_menu = null, slash_query = "", active_item_index = 0;
      function sync_focus_buttons() {
        document.querySelectorAll("[data-focus]").forEach(function (button) {
          var is_active = document.body.classList.contains("focus");
          if (button.classList.contains("focus-exit")) button.textContent = is_active ? "✕ 나가기" : "✕";
          else button.textContent = is_active ? "🎯 포커스 종료" : "🎯 포커스";
        });
      }
      function close_menu() {
        if (slash_format_menu) { slash_format_menu.remove(); slash_format_menu = null; }
        slash_query = ""; active_item_index = 0;
      }
      function filtered_slash_items() {
        var query_text = slash_query.toLowerCase();
        return SLASH_FORMAT_ITEMS.filter(function (item) {
          return !query_text || item.label.toLowerCase().indexOf(query_text) === 0 || item.label.toLowerCase().indexOf(query_text) >= 0
            || item.description.toLowerCase().indexOf(query_text) >= 0;
        });
      }
      function slash_group_of(item) {
        var label = item.label;
        if (["본문", "제목 1", "제목 2", "제목 3", "불릿 목록", "번호 목록", "체크 목록", "인용", "코드 블록", "표", "구분선"].indexOf(label) >= 0) return "형식";
        if (["이미지", "파일 추가", "링크", "이모지", "날짜"].indexOf(label) >= 0) return "미디어";
        if (["회의록", "주간 보고", "빈 표 (3×3)"].indexOf(label) >= 0) return "템플릿";
        return "위젯";
      }
      function render_menu(rect) {
        if (!rect || !rect.width) rect = page_contents_editor.container.getBoundingClientRect();
        if (!slash_format_menu) {
          slash_format_menu = document.createElement("div");
          slash_format_menu.className = "slashmenu";
          page_contents_editor.container.appendChild(slash_format_menu);
        }
        var items = filtered_slash_items();
        if (!items.length) { close_menu(); return; }
        slash_format_menu.innerHTML = "";
        var shown_group = "";
        items.forEach(function (item, index) {
          /* 컨플루언스식 그룹 헤더 — 위젯까지 스크롤로 보여줌(9개 잘라내지 않음) */
          var group = slash_group_of(item);
          if (group !== shown_group) {
            shown_group = group;
            var head = document.createElement("div");
            head.className = "shead";
            head.textContent = group;
            slash_format_menu.appendChild(head);
          }
          var button = document.createElement("button");
          button.type = "button";
          button.className = "srow" + (index === active_item_index ? " on" : "");
          button.innerHTML = "<span class=\"sico\">" + item.icon + "</span><span class=\"sname\">" + item.label + "</span><span class=\"sdesc\">" + item.description + "</span>";
          button.onmousedown = function (event) { event.preventDefault(); };
          button.onclick = function () { close_menu(); item.run(); };
          slash_format_menu.appendChild(button);
        });
        var editor_container_rect = page_contents_editor.container.getBoundingClientRect();
        slash_format_menu.style.left = Math.max(6, rect.left - editor_container_rect.left) + "px";
        slash_format_menu.style.top = rect.bottom - editor_container_rect.top + 6 + "px";
        var active_row = slash_format_menu.querySelectorAll(".srow")[active_item_index];
        if (active_row && active_row.scrollIntoView) active_row.scrollIntoView({ block: "nearest" });
      }
      function open_menu() {
        var rect = page_contents_editor.selection.getBoundingClientRect();
        if (!rect || !rect.width) rect = page_contents_editor.container.getBoundingClientRect();
        slash_query = ""; active_item_index = 0;
        render_menu(rect);
      }
      page_contents_editor.on("KeyDown", function (event) {
        var key = event.key;
        if (key === "Escape" && !slash_format_menu && document.body.classList.contains("focus")) {
          document.body.classList.remove("focus");
          sync_focus_buttons();
          return;
        }
        if (slash_format_menu) {
          if (key === "Escape") { close_menu(); return; }
          if (key === "ArrowDown") { event.preventDefault(); var down_items = filtered_slash_items(); active_item_index = down_items.length ? (active_item_index + 1) % down_items.length : 0; render_menu(page_contents_editor.selection.getBoundingClientRect()); return; }
          if (key === "ArrowUp") { event.preventDefault(); var up_items = filtered_slash_items(); active_item_index = up_items.length ? (active_item_index - 1 + up_items.length) % up_items.length : 0; render_menu(page_contents_editor.selection.getBoundingClientRect()); return; }
          if (key === "Enter" || key === "Tab") {
            var enter_items = filtered_slash_items();
            if (enter_items[active_item_index]) { event.preventDefault(); var selected_run = enter_items[active_item_index].run; close_menu(); selected_run(); }
            return;
          }
          if (key === "Backspace") {
            if (slash_query) { slash_query = slash_query.slice(0, -1); render_menu(page_contents_editor.selection.getBoundingClientRect()); }
            else close_menu();
            event.preventDefault();
            return;
          }
          if (key === " " || key === "/") { close_menu(); return; }
          /* 쿼리 글자(한글 IME·ascii·단문자) — 메뉴를 유지하고 input 이벤트가 이어받음.
             예전엔 아무 키나 눌러도 closeMenu()라 목록이 금방 죽었다. */
          if (key.length <= 2 || key === "Process" || key === "229" || key === "Unidentified") return;
          close_menu();
        } else if (key === "/") {
          open_menu();
          event.preventDefault();
        } else if (key === "@") {
          var node = page_contents_editor.selection.getNode();
          var txt = page_contents_editor.selection.getText();
          open_mention();
          event.preventDefault();
        }
      });

      /* 입력 문자 캐치 — 한글은 keydown이 아니라 input(insertText)으로 옴.
         getDoc()는 Init 이후에 산다. */
      page_contents_editor.on("Init", function () {
        page_contents_editor.getDoc().addEventListener("input", function (event) {
          if (!slash_format_menu) return;
          var input_char = event.data || "";
          if (!input_char) return;
          if (input_char === " ") { close_menu(); return; }
          slash_query += input_char;
          active_item_index = 0;
          /* 방금 들어간 글짜 지우기 (쿼리만 남긴다) — 실제 삽입된 글짜일 때만 */
          try {
            var rng = page_contents_editor.selection.getRng();
            if (rng.startContainer.nodeType === 3) {
              var text_at_start = rng.startContainer.textContent;
              var offset_at_start = rng.startOffset;
              if (offset_at_start >= input_char.length && text_at_start.slice(offset_at_start - input_char.length, offset_at_start) === input_char) {
                rng.setStart(rng.startContainer, offset_at_start - input_char.length);
                rng.setEnd(rng.startContainer, offset_at_start);
                rng.deleteContents();
              }
            }
          } catch (event) {}
          render_menu(page_contents_editor.selection.getBoundingClientRect());
        });
      });

      /* 멘션 메뉴 */
      var mention_menu = null;
      function open_mention() {
        if (mention_menu) { mention_menu.remove(); mention_menu = null; }
        if (!MEMBER_USERS.length) return;
        mention_menu = document.createElement("div");
        mention_menu.className = "slashmenu mention";
        var rect = page_contents_editor.selection.getBoundingClientRect();
        var editor_container_rect = page_contents_editor.container.getBoundingClientRect();
        mention_menu.style.left = Math.max(6, rect.left - editor_container_rect.left) + "px";
        mention_menu.style.top = rect.bottom - editor_container_rect.top + 6 + "px";
        MEMBER_USERS.forEach(function (member) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "srow";
          button.innerHTML = "<span class=\"sico\">@</span><span class=\"sname\">" + member.block_name + "</span>";
          button.onmousedown = function (event) { event.preventDefault(); };
          button.onclick = function () {
            mention_menu.remove(); mention_menu = null;
            page_contents_editor.insertContent("<span class=\"mention\">@" + member.block_name + "</span>&nbsp;");
          };
          mention_menu.appendChild(button);
        });
        page_contents_editor.container.appendChild(mention_menu);
        setTimeout(function () {
          var on_outside_mousedown = function (event) {
            if (mention_menu && !mention_menu.contains(event.target)) { mention_menu.remove(); mention_menu = null; }
            document.removeEventListener("mousedown", on_outside_mousedown);
          };
          document.addEventListener("mousedown", on_outside_mousedown);
        }, 0);
      }

      /* 인라인 코멘트 버블 */
      var comment_bubble = null, comment_pop = null, bubble_timer = null;
      function hide_bubble() {
        if (comment_bubble) { comment_bubble.remove(); comment_bubble = null; }
        if (comment_pop) { comment_pop.remove(); comment_pop = null; }
      }
      function selected_ranges() {
        var rng = page_contents_editor.selection.getRng();
        var editor_body = page_contents_editor.getBody();
        var preRng = page_contents_editor.dom.createRng();
        preRng.selectNodeContents(editor_body);
        preRng.setEnd(rng.startContainer, rng.startOffset);
        var postRng = page_contents_editor.dom.createRng();
        postRng.selectNodeContents(editor_body);
        postRng.setStart(rng.endContainer, rng.endOffset);
        return {
          selected: selected_text(),
          before: preRng.toString().slice(-40),
          after: postRng.toString().slice(0, 40),
        };
      }
      function selected_text() {
        var selection_api = page_contents_editor.selection;
        try {
          if (selection_api.getRng) return selection_api.getRng().toString();
        } catch (event) {}
        return spot.getText ? spot.getText() : "";
      }
      page_contents_editor.on("SelectionChange", function () {
        clearTimeout(bubble_timer);
        bubble_timer = setTimeout(function () {
          var selection = page_contents_editor.selection;
          if (!selection || selection.isCollapsed() || !selected_text().trim()) { hide_bubble(); return; }
          var rect = selection.getBoundingClientRect();
          if (!rect || !rect.width) { hide_bubble(); return; }
          var editor_container_rect = page_contents_editor.container.getBoundingClientRect();
          var iframe_element = document.querySelector(".tox-edit-area__iframe");
          var iframe_rect = iframe_element ? iframe_element.getBoundingClientRect() : { x: 0, y: 0 };
          if (!comment_bubble) {
            comment_bubble = document.createElement("button");
            comment_bubble.type = "button";
            comment_bubble.className = "inline-bubble";
            comment_bubble.textContent = "💬";
            comment_bubble.title = "인라인 코멘트";
            comment_bubble.style.position = "absolute";
            page_contents_editor.container.appendChild(comment_bubble);
          }
          comment_bubble.style.left = rect.right - editor_container_rect.left + 8 + "px";
          comment_bubble.style.top = rect.bottom - editor_container_rect.top - 6 + "px";
          comment_bubble.onclick = function () {
            if (comment_pop) { comment_pop.remove(); comment_pop = null; return; }
            var selection_info = selected_ranges();
            comment_pop = document.createElement("div");
            comment_pop.className = "inline-pop";
            comment_pop.innerHTML =
              "<q>" + selection_info.selected.slice(0, 60) + "</q>" +
              "<textarea rows=\"2\" placeholder=\"코멘트\"></textarea>" +
              "<div><button type=\"button\" class=\"iccancel\">취소</button>" +
              "<button type=\"button\" class=\"icok\">등록</button></div>";
            comment_pop.style.left = comment_bubble.style.left;
            comment_pop.style.position = "absolute";
            comment_pop.style.top = rect.bottom - editor_container_rect.top + 10 + "px";
            page_contents_editor.container.appendChild(comment_pop);
            var comment_textarea = comment_pop.querySelector("textarea");
            comment_textarea.focus();
            comment_pop.querySelector(".iccancel").onclick = function () { comment_pop.remove(); comment_pop = null; };
            comment_pop.querySelector(".icok").onclick = function () {
              var comment_body = comment_textarea.value.trim();
              if (!comment_body) { comment_textarea.focus(); return; }
              fetch("/pages/" + PAGE_ID + "/inline-comments", {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/x-www-form-urlencoded", "X-CSRF-Token": CSRF_TOKEN },
                "body": "anchor_before=" + encodeURIComponent(selection_info.before) +
                      "&anchor_after=" + encodeURIComponent(selection_info.after) +
                      "&anchor_selected=" + encodeURIComponent(selection_info.selected) +
                      "&body=" + encodeURIComponent(comment_body),
              }).then(function (response) { return response.json(); }).then(function (result) {
                if (result.ok) {
                  var rng = page_contents_editor.selection.getRng();
                  try {
                    var marked_span = page_contents_editor.dom.create("span", { class: "inline-mark", "data-mark": result.id });
                    rng.surroundContents(marked_span);
                  } catch (event) {}
                }
                hide_bubble();
              });
            };
          };
        }, 220);
      });

      /* ── 이미지 리사이즈 핸들 (컨플루언스식) ── */
      var handle_wrap = null;
      function selected_image_node() {
        var node = page_contents_editor.selection.getNode();
        if (!node) return null;
        if (node.nodeName === "IMG") return node;
        if (node.querySelector) { var inner_image = node.querySelector("img"); if (inner_image) return inner_image; }
        return null;
      }
      function remove_resize_handles() { if (handle_wrap) { handle_wrap.remove(); handle_wrap = null; } }
      function draw_resize_handles() {
        var image_node = selected_image_node();
        remove_resize_handles();
        if (!image_node) return;
        var rect = image_node.getBoundingClientRect();
        if (!rect.width) return;
        var editor_container_rect = page_contents_editor.container.getBoundingClientRect();
        var iframe_element = document.querySelector(".tox-edit-area__iframe");
        var iframe_rect = iframe_element ? iframe_element.getBoundingClientRect() : { x: 0, y: 0 };
        handle_wrap = document.createElement("div");
        handle_wrap.className = "resize-overlay";
        handle_wrap.style.position = "absolute";
        handle_wrap.style.left = rect.left - editor_container_rect.left + "px";
        handle_wrap.style.top = rect.top - editor_container_rect.top + "px";
        handle_wrap.style.width = rect.width + "px";
        handle_wrap.style.height = rect.height + "px";
        var size_chip = document.createElement("div");
        size_chip.className = "resize-chip";
        size_chip.textContent = Math.round(rect.width) + "×" + Math.round(rect.height);
        handle_wrap.appendChild(size_chip);
        var handle_spots = [
          ["nw", 0, 0, "nwse"], ["ne", 1, 0, "nesw"],
          ["sw", 0, 1, "nesw"], ["se", 1, 1, "nwse"],
          ["e", 1, 0.5, "ew"], ["s", 0.5, 1, "ns"],
        ];
        handle_spots.forEach(function (spot) {
          var handle_element = document.createElement("div");
          handle_element.className = "resize-handle resize-handle-" + spot[0];
          handle_element.style.left = spot[1] * 100 + "%";
          handle_element.style.top = spot[2] * 100 + "%";
          handle_element.addEventListener("mousedown", function (mouse_event) {
            mouse_event.preventDefault();
            mouse_event.stopPropagation();
            var start_width = image_node.width || rect.width, start_height = image_node.height || rect.height;
            var start_x = mouse_event.clientX, start_y = mouse_event.clientY;
            /* 마우스가 iframe 위로 가면 호스트 document가 못 받음 → 양쪽 다 리슨 */
            var listen_docs = [document];
            try { listen_docs.push(page_contents_editor.getDoc()); } catch (event) {}
            function on_mouse_move(move_event) {
              window.__resize_move_count = (window.__resize_move_count || 0) + 1;
              var new_width = Math.max(40, start_width + (move_event.clientX - start_x));
              var new_height = Math.max(30, start_height + (move_event.clientY - start_y));
              if (spot[0] === "e") new_height = start_height;
              else if (spot[0] === "s") new_width = Math.round(new_height * (start_width / start_height));
              else new_height = Math.round(new_width * (start_height / start_height === 0 ? 1 : start_width / start_height ? start_height / start_width : 1));
              if (spot[0] === "nw" || spot[0] === "sw" || spot[0] === "ne" || spot[0] === "se") new_height = Math.round(new_width * (start_height / start_width));
              page_contents_editor.dom.setAttrib(image_node, "width", Math.round(new_width) + "px");
              page_contents_editor.dom.setAttrib(image_node, "height", Math.round(new_height) + "px");
              size_chip.textContent = Math.round(new_width) + "×" + Math.round(new_height);
            }
            function on_mouse_up() {
              listen_docs.forEach(function (target_doc) {
                target_doc.removeEventListener("mousemove", on_mouse_move);
                target_doc.removeEventListener("mouseup", on_mouse_up);
              });
              page_contents_editor.nodeChanged();
              draw_resize_handles();
            }
            listen_docs.forEach(function (target_doc) {
              target_doc.addEventListener("mousemove", on_mouse_move);
              target_doc.addEventListener("mouseup", on_mouse_up);
            });
          });
          handle_wrap.appendChild(handle_element);
        });
        page_contents_editor.container.appendChild(handle_wrap);
      }
      page_contents_editor.on("NodeChange", draw_resize_handles);
      page_contents_editor.on("SelectionChange", draw_resize_handles);
      page_contents_editor.on("SetContent", draw_resize_handles);

      /* ── 표 셀 병합/분할 컨텍스트 바 ── */
      var table_bar = null;
      function remove_table_bar() { if (table_bar) { table_bar.remove(); table_bar = null; } }
      function build_cell_grid(table) {
        var table_rows = page_contents_editor.dom.select("tr", table);
        var rows = table_rows.map(function (table_row) {
          return { row_element: table_row, cells: [].slice.call(table_row.children).filter(function (cell) {
            return cell.nodeName === "TD" || cell.nodeName === "TH"; }) };
        });
        var cover_grid = rows.map(function () { return {}; });
        rows.forEach(function (row, row_index) {
          var col_index = 0;
          row.cells.forEach(function (cell, index) {
            var col_span = parseInt(cell.getAttribute("colspan") || "1", 10);
            var row_span = parseInt(cell.getAttribute("rowspan") || "1", 10);
            for (var row_offset = 0; row_offset < row_span; row_offset++) {
              var covered_row = row_index + row_offset;
              if (!cover_grid[covered_row]) cover_grid[covered_row] = {};
              for (var col_offset = 0; col_offset < col_span; col_offset++) {
                cover_grid[covered_row][col_index + col_offset] = { row_index: row_index, element: cell, top: row_offset === 0 && col_offset === 0 };
              }
            }
            col_index += col_span;
          });
        });
        return { rows: rows, cover: cover_grid };
      }
      function selected_cells() {
        var rng = page_contents_editor.selection.getRng();
        var spot = page_contents_editor.dom.getParent(rng.startContainer, "td,th");
        var end_cell = page_contents_editor.dom.getParent(rng.endContainer, "td,th");
        if (!spot || !end_cell) return null;
        var table = page_contents_editor.dom.getParent(spot, "table");
        if (!table || page_contents_editor.dom.getParent(end_cell, "table") !== table) return null;
        var grid = build_cell_grid(table);
        function find_cell_rc(element) {
          for (var row_index = 0; row_index < grid.rows.length; row_index++) {
            for (var col_index = 0; col_index < 80; col_index++) {
              var cover_cell = grid.cover[row_index] && grid.cover[row_index][col_index];
              if (cover_cell && cover_cell.element === element) return { row: row_index, col_index: col_index };
            }
          }
          return null;
        }
        var start_rc = find_cell_rc(spot), end_rc = find_cell_rc(end_cell);
        if (!start_rc || !end_rc) return null;
        var start_row = Math.min(start_rc.row, end_rc.row), end_row = Math.max(start_rc.row, end_rc.row);
        var start_col = Math.min(start_rc.col_index, end_rc.col_index), end_col = Math.max(start_rc.col_index, end_rc.col_index);
        var covered = [];
        for (var row_index = start_row; row_index <= end_row; row_index++) {
          for (var col_index = start_col; col_index <= end_col; col_index++) {
            var cover_cell = grid.cover[row_index] && grid.cover[row_index][col_index];
            if (cover_cell && covered.indexOf(cover_cell.element) < 0) covered.push(cover_cell.element);
          }
        }
        var first_cover_cell = null;
        for (var row_scan = start_row; row_scan <= end_row && !first_cover_cell; row_scan++) {
          for (var col_scan = start_col; col_scan <= end_col; col_scan++) {
            var top_cover_cell = grid.cover[row_scan] && grid.cover[row_scan][col_scan];
            if (top_cover_cell && top_cover_cell.top) { first_cover_cell = top_cover_cell.element; break; }
          }
        }
        return { table: table, grid: grid, start_row: start_row, end_row: end_row, start_col: start_col, end_col: end_col,
                 first_cell: first_cover_cell || covered[0], covered: covered };
      }
      function merge_table_cells(selected) {
        var first_cell = selected.first_cell;
        first_cell.setAttribute("colspan", selected.end_col - selected.start_col + 1);
        first_cell.setAttribute("rowspan", selected.end_row - selected.start_row + 1);
        selected.covered.forEach(function (element) {
          if (element !== first_cell && element.parentNode) element.parentNode.removeChild(element);
        });
        page_contents_editor.nodeChanged();
        remove_table_bar();
        page_contents_editor.push_undo_state();
      }
      function split_table_cells(selected) {
        var first_cell = selected.first_cell;
        var col_span = parseInt(first_cell.getAttribute("colspan") || "1", 10);
        var row_span = parseInt(first_cell.getAttribute("rowspan") || "1", 10);
        first_cell.setAttribute("colspan", 1);
        first_cell.setAttribute("rowspan", 1);
        for (var row_index = selected.start_row; row_index <= selected.end_row; row_index++) {
          var row = selected.grid.rows[row_index];
          var accumulated_width = 0, insert_at = row.cells.length;
          for (var index = 0; index < row.cells.length; index++) {
            var candidate_cell = row.cells[index];
            var cell_width = parseInt(candidate_cell.getAttribute("colspan") || "1", 10);
            if (accumulated_width + cell_width > selected.start_col) { insert_at = index; break; }
            accumulated_width += cell_width;
          }
          var extra_count = row_index === selected.start_row ? col_span - 1 : col_span;
          var split_width = first_cell.style.width ? Math.round(parseInt(first_cell.style.width, 10) / col_span) : 0;
          for (var repeat = 0; repeat < extra_count; repeat++) {
            var new_cell = page_contents_editor.dom.create("td", {}, page_contents_editor.dom.create("br", null, ""));
            if (split_width) new_cell.style.width = split_width + "px";
            row.row_element.insertBefore(new_cell, row.cells[insert_at] || null);
            row.cells.splice(insert_at, 0, new_cell);
          }
        }
        equalize_column_widths({ grid: build_cell_grid(selected.table) });
        page_contents_editor.nodeChanged();
        remove_table_bar();
        page_contents_editor.push_undo_state();
      }
      function create_bar_button(label, run, title) {
        var button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        if (title) button.title = title;
        button.onmousedown = function (event) { event.preventDefault(); };
        button.onclick = function () { run(); };
        return button;
      }
      function clear_drag_selection() {
        page_contents_editor.getBody().querySelectorAll(".drag-sel").forEach(function (element) { element.classList.remove("drag-sel"); });
      }
      function cell_rc_of(grid, element) {
        for (var row_index = 0; row_index < grid.rows.length; row_index++) {
          for (var col_index = 0; col_index < 80; col_index++) {
            var cover_cell = grid.cover[row_index] && grid.cover[row_index][col_index];
            if (cover_cell && cover_cell.element === element) return { row: row_index, col_index: col_index };
          }
        }
        return null;
      }
      function selection_from_rect(table, grid, start_rc, end_rc) {
        var start_row = Math.min(start_rc.row, end_rc.row), end_row = Math.max(start_rc.row, end_rc.row);
        var start_col = Math.min(start_rc.col_index, end_rc.col_index), end_col = Math.max(start_rc.col_index, end_rc.col_index);
        var covered = [];
        for (var row_index = start_row; row_index <= end_row; row_index++) {
          for (var col_index = start_col; col_index <= end_col; col_index++) {
            var cover_cell = grid.cover[row_index] && grid.cover[row_index][col_index];
            if (cover_cell && covered.indexOf(cover_cell.element) < 0) covered.push(cover_cell.element);
          }
        }
        var first_cell = null;
        for (var row_scan2 = start_row; row_scan2 <= end_row && !first_cell; row_scan2++) {
          for (var col_scan2 = start_col; col_scan2 <= end_col; col_scan2++) {
            var top_cover_cell = grid.cover[row_scan2] && grid.cover[row_scan2][col_scan2];
            if (top_cover_cell && top_cover_cell.top) { first_cell = top_cover_cell.element; break; }
          }
        }
        return { table: table, grid: grid, start_row: start_row, end_row: end_row, start_col: start_col, end_col: end_col,
                 first_cell: first_cell || covered[0], covered: covered };
      }
      function equalize_column_widths(selected) {
        var total_columns = 0;
        selected.grid.cover.forEach(function (row) {
          Object.keys(row).forEach(function (key) { total_columns = Math.max(total_columns, Number(key) + 1); });
        });
        for (var col_index = 0; col_index < total_columns; col_index++) {
          var column_width = 0;
          for (var row_index = 0; row_index < selected.grid.rows.length; row_index++) {
            var cover_cell = selected.grid.cover[row_index] && selected.grid.cover[row_index][col_index];
            if (cover_cell && cover_cell.top) column_width = Math.max(column_width, cover_cell.element.getBoundingClientRect().width);
          }
          if (!column_width) continue;
          for (var row_scan2 = 0; row_scan2 < selected.grid.rows.length; row_scan2++) {
            var top_cover_cell = selected.grid.cover[row_scan2] && selected.grid.cover[row_scan2][col_index];
            if (top_cover_cell) top_cover_cell.element.style.width = Math.round(column_width) + "px";
          }
        }
        page_contents_editor.nodeChanged();
        remove_table_bar();
        page_contents_editor.push_undo_state();
      }
      function set_cell_background(selected, color) {
        selected.covered.forEach(function (element) {
          if (color) element.style.backgroundColor = color;
          else element.style.backgroundColor = "";
        });
        page_contents_editor.nodeChanged();
        remove_table_bar();
        page_contents_editor.push_undo_state();
      }
      function add_table_row(selected, below) {
        var grid = selected.grid;
        var ref_index = below ? grid.rows.length - 1 : 0;
        var cover_row = grid.cover[ref_index] || {};
        var total_columns = 0;
        grid.cover.forEach(function (row) {
          Object.keys(row).forEach(function (key) { total_columns = Math.max(total_columns, Number(key) + 1); });
        });
        var table_row = page_contents_editor.dom.create("tr", {});
        /* 열 지도 기준 — 위쪽 rowspan이 덮은 열은 건너뛰고, 병합(colspan)·너비·배경색을 그대로 따라가야 사각형 유지 */
        for (var col_index = 0; col_index < total_columns; col_index++) {
          var cover_cell = cover_row[col_index];
          if (!cover_cell) {
            table_row.appendChild(page_contents_editor.dom.create("td", {}, page_contents_editor.dom.create("br", null, "")));
            continue;
          }
          if (cover_cell.row_index !== ref_index) continue;
          if (!cover_cell.top) continue; /* 같은 행의 병합 셀이 이미 덮은 열 */
          var source = cover_cell.element;
          var span = parseInt(source.getAttribute("colspan") || "1", 10);
          var new_cell = page_contents_editor.dom.create("td", {}, page_contents_editor.dom.create("br", null, ""));
          if (span > 1) new_cell.setAttribute("colspan", span);
          if (source.style.width) new_cell.style.width = source.style.width;
          if (source.style.backgroundColor) new_cell.style.backgroundColor = source.style.backgroundColor;
          table_row.appendChild(new_cell);
        }
        var reference = below ? grid.rows[grid.rows.length - 1] : grid.rows[0];
        reference.row_element.parentNode.insertBefore(table_row, below ? reference.row_element.nextSibling : reference.row_element);
        equalize_column_widths({ grid: build_cell_grid(reference.row_element.parentNode.parentNode) });
        page_contents_editor.nodeChanged();
        remove_table_bar();
        page_contents_editor.push_undo_state();
      }
      function add_table_column(selected, right) {
        var grid = selected.grid;
        var total_columns = 0;
        grid.cover.forEach(function (row) {
          Object.keys(row).forEach(function (key) { total_columns = Math.max(total_columns, Number(key) + 1); });
        });
        var new_col = right ? total_columns : 0;
        grid.rows.forEach(function (row, row_index) {
          var cover_cell = grid.cover[row_index] && grid.cover[row_index][new_col];
          if (cover_cell && cover_cell.row_index !== row_index) return; /* 위쪽 rowspan이 덮은 행 */
          var reference = right ? row.cells[row.cells.length - 1] : row.cells[0];
          var new_cell = page_contents_editor.dom.create("td", {}, page_contents_editor.dom.create("br", null, ""));
          if (reference && reference.style.width) new_cell.style.width = reference.style.width;
          reference.parentNode.insertBefore(new_cell, right ? reference.nextSibling : reference);
        });
        equalize_column_widths({ grid: build_cell_grid(grid.rows[0].row_element.parentNode) });
        page_contents_editor.nodeChanged();
        remove_table_bar();
        page_contents_editor.push_undo_state();
      }
      var CELL_BACKGROUND_COLORS = ["#e9f2ff", "#e3fced", "#fff0b3", "#ffebe6", "#f4f5f7"];
      function render_table_bar(selected) {
        var col_span = parseInt(selected.first_cell.getAttribute("colspan") || "1", 10);
        var row_span = parseInt(selected.first_cell.getAttribute("rowspan") || "1", 10);
        var can_merge = selected.covered.length >= 2;
        var can_split = col_span > 1 || row_span > 1;
        var rect = selected.first_cell.getBoundingClientRect();
        var editor_container_rect = page_contents_editor.container.getBoundingClientRect();
        var iframe_element = document.querySelector(".tox-edit-area__iframe");
        var iframe_rect = iframe_element ? iframe_element.getBoundingClientRect() : { x: 0, y: 0 };
        table_bar = document.createElement("div");
        table_bar.className = "table-bar";
        table_bar.style.position = "absolute";
        table_bar.style.left = Math.max(4, rect.left - editor_container_rect.left) + "px";
        table_bar.style.top = Math.max(4, rect.top - editor_container_rect.top - 34) + "px";
        table_bar.appendChild(create_bar_button("⇔", function () { equalize_column_widths(selected); }, "컬럼 너비 동일하게"));
        table_bar.appendChild(create_bar_button("＋행", function () { add_table_row(selected, true); }, "행 아래 추가"));
        table_bar.appendChild(create_bar_button("＋열", function () { add_table_column(selected, true); }, "열 오른쪽 추가"));
        if (can_merge) {
          table_bar.appendChild(create_bar_button("▦ 병합 (" + selected.covered.length + "칸)", function () { merge_table_cells(selected); }));
        }
        if (can_split) {
          table_bar.appendChild(create_bar_button("▤ 분할", function () { split_table_cells(selected); }));
        }
        var background_swatch = document.createElement("span");
        background_swatch.className = "bar-swatches";
        CELL_BACKGROUND_COLORS.forEach(function (color_value) {
          var spot = document.createElement("button");
          spot.type = "button";
          spot.className = "bar-sw";
          spot.style.background = color_value;
          spot.title = "배경색 " + color_value;
          spot.onmousedown = function (event) { event.preventDefault(); };
          spot.onclick = function () { set_cell_background(selected, color_value); };
          background_swatch.appendChild(spot);
        });
        var none_swatch = document.createElement("button");
        none_swatch.type = "button";
        none_swatch.className = "bar-sw bar-sw-none";
        none_swatch.textContent = "∅";
        none_swatch.title = "배경색 지우기";
        none_swatch.onmousedown = function (event) { event.preventDefault(); };
        none_swatch.onclick = function () { set_cell_background(selected, ""); };
        background_swatch.appendChild(none_swatch);
        table_bar.appendChild(background_swatch);
        page_contents_editor.container.appendChild(table_bar);
      }
      function show_table_bar() {
        var selected = selected_cells();
        window.__last_selection = selected ? { covered: selected.covered.length, start_col: selected.start_col, end_col: selected.end_col } : null;
        remove_table_bar();
        clear_drag_selection();
        if (!selected || !selected.first_cell) return;
        render_table_bar(selected);
      }
      /* ── 표 호버 ＋ 존 (행/열 추가) ── */
      var table_zones = null, hovered_table = null, zone_timer = null;
      function remove_table_zones() {
        if (table_zones) { table_zones.forEach(function (zone) { zone.remove(); }); table_zones = null; }
      }
      function frame_xy(rect) {
        var editor_container_rect = page_contents_editor.container.getBoundingClientRect();
        var iframe_element = document.querySelector(".tox-edit-area__iframe");
        var iframe_rect = iframe_element ? iframe_element.getBoundingClientRect() : { x: 0, y: 0 };
        return { x: rect.left - editor_container_rect.left, y: rect.top - editor_container_rect.top };
      }
      function draw_table_zones() {
        remove_table_zones();
        if (!hovered_table || !page_contents_editor.getBody().contains(hovered_table)) return;
        var grid = build_cell_grid(hovered_table);
        if (!grid.rows.length) return;
        table_zones = [];
        function create_zone_plus(left, top, run, title) {          var button = document.createElement("button");
          button.type = "button";
          button.className = "table-zone";
          button.textContent = "+";
          button.title = title;
          var point = frame_xy({ left: left, top: top });
          button.style.position = "absolute";
          button.style.left = point.x + "px";
          button.style.top = point.y + "px";
          button.onmousedown = function (event) { event.preventDefault(); };
          button.onclick = function () { run(); draw_table_zones(); };
          page_contents_editor.container.appendChild(button);
          table_zones.push(button);
        }
        grid.rows.forEach(function (row) {
          var cell = row.cells[row.cells.length - 1];
          if (!cell) return;
          var rect = cell.getBoundingClientRect();
          create_zone_plus(rect.right + 3, rect.top + rect.height / 2 - 10,
            function () { add_table_row({ grid: grid, covered: [cell] }, true); }, "행 아래 추가");
        });
        var last_row = grid.rows[grid.rows.length - 1];
        var row_rect = last_row.row_element.getBoundingClientRect();
        Object.keys(grid.cover[grid.rows.length - 1] || {}).map(Number).sort().forEach(function (col_index) {
          var cover_cell = grid.cover[grid.rows.length - 1][col_index];
          var rect = cover_cell.element.getBoundingClientRect();
          create_zone_plus(rect.left + rect.width / 2 - 10, row_rect.bottom + 3,
            function () { add_table_column({ grid: grid }, true); }, "열 오른쪽 추가");
        });
      }
      function schedule_table_zones() {
        clearTimeout(zone_timer);
        zone_timer = setTimeout(draw_table_zones, 140);
      }
      /* ── 셀 드래그 선택 → 바 ── */
      var drag_anchor = null;
      page_contents_editor.on("Init", function () {
        var doc = page_contents_editor.getDoc();
        doc.addEventListener("mousedown", function (event) {
          var table_cell = event.target.closest && event.target.closest("td,th");
          if (!table_cell) { drag_anchor = null; return; }
          var table = page_contents_editor.dom.getParent(table_cell, "table");
          if (!table) { drag_anchor = null; return; }
          drag_anchor = { table: table, grid: build_cell_grid(table), anchor_rc: cell_rc_of(build_cell_grid(table), table_cell) };
        });
        doc.addEventListener("mousemove", function (event) {
          /* 호버 존 — 오버레이(존/바/핸들/버블) 위로 가면 유지해야 클릭 가능 */
          var overlay_node = function (node) {
            return node && node.closest && node.closest(".table-zone, .table-bar, .resize-overlay, .inline-bubble, .inline-pop");
          };
          var table_node = event.target.closest && event.target.closest("table");
          if (table_node) { hovered_table = table_node; schedule_table_zones(); }
          else if (!overlay_node(event.target) && !overlay_node(event.relatedTarget)) {
            hovered_table = null;
            remove_table_zones();
          }
          /* 드래그 선택 */
          if (!drag_anchor) return;
          var cell_under = event.target.closest && event.target.closest("td,th");
          if (!cell_under || page_contents_editor.dom.getParent(cell_under, "table") !== drag_anchor.table) return;
          var end_rc = cell_rc_of(drag_anchor.grid, cell_under);
          if (!end_rc || !drag_anchor.anchor_rc) return;
          var selected = selection_from_rect(drag_anchor.table, drag_anchor.grid, drag_anchor.anchor_rc, end_rc);
          clear_drag_selection();
          selected.covered.forEach(function (element) { element.classList.add("drag-sel"); });
          remove_table_bar();
          render_table_bar(selected);
        });
        doc.addEventListener("mouseup", function () { drag_anchor = null; });
      });
      page_contents_editor.on("SelectionChange", function () {
        clearTimeout(show_table_bar.timer);
        show_table_bar.timer = setTimeout(show_table_bar, 260);
      });
      window.__show_table_bar = show_table_bar;
      page_contents_editor.on("NodeChange", function () {
        clearTimeout(show_table_bar.timer);
        show_table_bar.timer = setTimeout(show_table_bar, 260);
      });
      /* ── 전체 펼침/접기 (에디터·뷰 공통, 위키 js가 호스트+iframe 둘 다 만짐) ── */
      var original_remove_table_bar = remove_table_bar;
      remove_table_bar = function () { original_remove_table_bar(); clear_drag_selection(); };

      /* ── 드래프트 설정 창: 끌기 + 접기 ── */
      var draft_card = document.querySelector("[data-draft-card]");
      if (draft_card) {
        var draft_drag_handle = draft_card.querySelector("[data-drag-handle]");
        var draft_toggle = draft_card.querySelector("[data-draft-toggle]");
        var drag_start_x = 0, drag_start_y = 0, is_dragging = false;
        draft_drag_handle.addEventListener("mousedown", function (mouse_event) {
          window.__draft_drag_count = (window.__draft_drag_count || 0) + 1;
          is_dragging = true;
          drag_start_x = mouse_event.clientX;
          drag_start_y = mouse_event.clientY;
          mouse_event.preventDefault();
        });
        document.addEventListener("mousemove", function (mouse_event) {
          if (is_dragging) window.__draft_move_count = (window.__draft_move_count || 0) + 1;
          if (!is_dragging) return;
          draft_card.style.left = (mouse_event.clientX - drag_start_x) + "px";
          draft_card.style.top = (mouse_event.clientY - drag_start_y) + "px";
        });
        document.addEventListener("mouseup", function () { is_dragging = false; });
        draft_toggle.addEventListener("click", function () {
          var is_active = draft_card.classList.toggle("draft-collapsed");
          draft_toggle.textContent = is_active ? "⤓" : "✕";
          draft_toggle.title = is_active ? "펼치기" : "접기";
        });
      }

      /* ── 본문 이미지 바 — 폭/정렬/캡션 (첨부 스타일 저장) ── */
      page_contents_editor.getBody().addEventListener("click", function (event) {
        var image = event.target.closest && event.target.closest("img");
        if (!image) return;
        var match = /\/attachments\/(\d+)\/raw/.exec(image.getAttribute("src") || "");
        if (!match) return;
        var aux = page_contents_editor.aux;
        aux.innerHTML = "";
        page_contents_editor.place_aux(image);
        aux.hidden = false;
        function current_style() {
          var cap_node = image.parentNode && image.parentNode.tagName === "FIGURE"
            ? image.parentNode.querySelector("figcaption") : null;
          return {
            width: image.style.width ? parseInt(image.style.width, 10) || 0 : 0,
            align: image.style.marginLeft === "auto" && image.style.marginRight === "auto" ? "center"
              : image.style.marginLeft === "auto" ? "right"
              : image.style.marginRight === "auto" ? "left" : "",
            caption: cap_node ? cap_node.textContent : "",
          };
        }
        function save_style(fields) {
          var token = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";
          var formdata = new FormData();
          formdata.append("csrf", token);
          Object.keys(fields).forEach(function (key) { formdata.append(key, fields[key]); });
          fetch("/attachments/" + match[1] + "/style", { method: "POST", body: formdata, credentials: "same-origin" })
            .then(function (response) { return response.ok ? response.json() : null; })
            .then(function (style) {
              if (!style) return;
              apply_image_format(image, style);
              page_contents_editor.nodeChanged(true);
              page_contents_editor.close_popover();
            })
            .catch(function () {});
        }
        function add_item(label, run) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "tox-collection__item";
          button.textContent = label;
          button.onmousedown = function (mouse_event) { mouse_event.preventDefault(); };
          button.onclick = run;
          aux.appendChild(button);
        }
        [[25, "폭 25%"], [50, "폭 50%"], [75, "폭 75%"], [100, "폭 100%"]].forEach(function (pair) {
          add_item(pair[1], function () { var now = current_style(); now.width = pair[0]; save_style(now); });
        });
        [["왼쪽", "left"], ["가운데", "center"], ["오른쪽", "right"]].forEach(function (pair) {
          add_item("정렬 " + pair[0], function () { var now = current_style(); now.align = pair[1]; save_style(now); });
        });
        add_item("캡션", function () {
          var now = current_style();
          now.caption = window.prompt("캡션 글자", now.caption) || "";
          save_style(now);
        });
        add_item("형식 해제", function () { save_style({ width: 0, align: "", caption: "" }); });
      });
      function apply_image_format(image, style) {
        if (!style) return;
        image.style.width = style.width ? style.width + "%" : "";
        image.style.display = style.align || style.caption ? "block" : "";
        image.style.marginLeft = style.align === "center" || style.align === "right" ? "auto" : "";
        image.style.marginRight = style.align === "center" || style.align === "left" ? "auto" : "";
        var parent = image.parentNode;
        if (style.caption) {
          if (parent.tagName !== "FIGURE") {
            var figure = document.createElement("figure");
            figure.className = "image";
            parent.insertBefore(figure, image);
            figure.appendChild(image);
            parent = figure;
          }
          var cap = parent.querySelector("figcaption");
          if (cap) cap.textContent = style.caption;
          else { cap = document.createElement("figcaption"); cap.textContent = style.caption; parent.appendChild(cap); }
        } else if (parent.tagName === "FIGURE" && parent.childNodes.length === 1) {
          parent.parentNode.insertBefore(image, parent);
          parent.remove();
        }
      }

      /* ── 툴바 훅 — 셋업 클로저 함수를 에디터 표면에 노출 ── */
      page_contents_editor.pick_file = open_file_picker;
      page_contents_editor.click_button = click_button;
      page_contents_editor.insert_link = insert_link;
      page_contents_editor.focus_first_cell = focus_first_cell;
      page_contents_editor.on_scroll = function () { draw_resize_handles(); remove_table_bar(); };
      page_contents_editor.open_table_menu = function () {
        var aux = page_contents_editor.aux;
        var picker = null;
        aux.innerHTML = "";
        page_contents_editor.place_aux(page_contents_editor.table_button);
        aux.hidden = false;
        var menu = document.createElement("div");
        menu.className = "tox-collection";
        function show_picker() {
          if (picker) return;
          picker = document.createElement("div");
          picker.className = "tox-insert-table-picker";
          for (var row = 1; row <= 5; row++) {
            for (var col = 1; col <= 6; col++) {
              var cell = document.createElement("button");
              cell.type = "button";
              cell.setAttribute("role", "button");
              cell.setAttribute("aria-label", col + " columns, " + row + " rows");
              /* var 클로저 — 셀마다 바인딩(모두 마지막 셀을 보던 버그) */
              (function (bound_cell) {
                bound_cell.onmouseenter = function () {
                  picker.querySelectorAll(".on").forEach(function (on) { on.classList.remove("on"); });
                  bound_cell.classList.add("on");
                };
                bound_cell.onclick = function () {
                  var parts = bound_cell.getAttribute("aria-label").split(" ");
                  insert_table(Number(parts[2]), Number(parts[0]));
                };
              })(cell);
              picker.appendChild(cell);
            }
          }
          aux.appendChild(picker);
        }
        function insert_table(rows, cols) {
          var html = "<table><thead><tr>";
          for (var col = 1; col <= cols; col++) html += "<th>열" + col + "</th>";
          html += "</tr></thead><tbody>";
          for (var row = 1; row < rows; row++) {
            html += "<tr>";
            for (var inner = 1; inner <= cols; inner++) html += "<td><br data-mce-bogus=\"1\"/></td>";
            html += "</tr>";
          }
          html += "</tbody></table>";
          page_contents_editor.insertContent(html);
          focus_first_cell();
          page_contents_editor.close_popover();
        }
        function item(label, run, hover_picker) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "tox-collection__item";
          button.textContent = label;
          button.onmousedown = function (event) { event.preventDefault(); };
          if (hover_picker) button.onmouseenter = show_picker;
          button.onclick = function () { run(); page_contents_editor.close_popover(); };
          menu.appendChild(button);
        }
        function with_grid(run) {
          return function () {
            var selected = selected_cells();
            if (selected) { run(selected); page_contents_editor.nodeChanged(true); }
          };
        }
        item("표 삽입", function () { show_picker(); }, true);
        item("행 아래 추가", with_grid(function (sel) { add_table_row(sel, true); }));
        item("행 위 추가", with_grid(function (sel) { add_table_row(sel, false); }));
        item("행 삭제", with_grid(function (sel) {
          var rows = sel.grid.rows;
          if (rows.length) rows[rows.length - 1].row_element.remove();
        }));
        item("열 우측 추가", with_grid(function (sel) { add_table_column(sel, true); }));
        item("열 좌측 추가", with_grid(function (sel) { add_table_column(sel, false); }));
        item("열 삭제", with_grid(function (sel) {
          sel.grid.rows.forEach(function (row) {
            var cells = row.cells;
            if (cells.length) cells[cells.length - 1].element.remove();
          });
        }));
        item("병합", with_grid(merge_table_cells));
        item("분할", with_grid(split_table_cells));
        item("배경색", with_grid(function (sel) { set_cell_background(sel, "#fff0b3"); }));
        item("배경 지우기", with_grid(function (sel) { set_cell_background(sel, ""); }));
        item("너비 동일", with_grid(equalize_column_widths));
        aux.appendChild(menu);
        /* 그리드 동시 오픈 — 첫 실 마우스 무움(삼킴) 함정 대비, 메뉴+피커 한 번에 */
        show_picker();
      };
    }

    var page_contents_editor = make_editor();
    setup_editor(page_contents_editor);
    page_contents_editor.start();
    window.tinymce = { get: function (name) { return name === "body" ? page_contents_editor : null; } };
})();
