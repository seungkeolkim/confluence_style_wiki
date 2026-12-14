/* ── TinyMCE — 컨플루언스 에디터 흉내 ─────────────────────────
   슬래시 메뉴(/) · 멘션(@) · 인라인 코멘트 버블 · 표/이미지 도구 */
(function () {
  "use strict";
  var form = document.getElementById("editor-form");
  if (!form || !window.tinymce) return;

  var PAGE_ID = form.dataset.pageId;
  var SPACE_KEY = form.dataset.spaceKey || "";
  var CSRF_TOKEN = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";
  var ta = document.getElementById("body");
  if (ta) ta.style.visibility = "visible";
  var MEMBER_USERS = [];
  try {
    MEMBER_USERS = JSON.parse(
      (document.querySelector("[data-users]") || { textContent: "[]" }).textContent || "[]"
    );
  } catch (e) { MEMBER_USERS = []; }

  var FONT_FORMATS = [
    "기본&'Apple SD Gothic Neo','Malgun Gothic','Segoe UI',sans-serif",
    "명조&'Noto Serif KR','Nanum Myeongjo',serif",
    "모노&'D2 Coding','SFMono-Regular',Consolas,monospace",
  ].join(";");

  var COLOR_MAP = [
    "#172b4d:#172b4d", "#44546f:#44546f", "#626f86:#626f86", "#9fadbi:#9fadbi",
    "#ffffff:#ffffff", "#de350b:#de350b", "#ff5630:#ff5630", "#ff8b00:#ff8b00",
    "#ffc40f:#ffc40f", "#36b37e:#36b37e", "#00a3bf:#00a3bf", "#1d6fdc:#1d6fdc",
    "#0052cc:#0052cc", "#6554c0:#6554c0", "#8777d9:#8777d9", "#e9f2ff:#e9f2ff",
    "#fff0b3:#fff0b3", "#e3fced:#e3fced", "#ffebe6:#ffebe6", "#f4f5f7:#f4f5f7",
  ].join(",");

  var TEMPLATES = [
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
  function uploadFile(file, onDone) {
    var fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("page_id", PAGE_ID);
    fd.append("space_key", SPACE_KEY);
    fd.append("csrf", CSRF_TOKEN);
    var xhr = new XMLHttpRequest();
    xhr.withCredentials = true;
    xhr.onload = function () {
      var j = {};
      try { j = JSON.parse(xhr.responseText); } catch (e) {}
      if (j.location) onDone(j);
    };
    xhr.open("POST", "/api/attachments/upload");
    xhr.setRequestHeader("X-CSRF-Token", CSRF_TOKEN);
    xhr.send(fd);
  }

  tinymce.init({
    selector: "#body",
    base_url: "/static/tinymce",
    suffix: ".min",
    language: "ko_KR",
    language_url: "/static/tinymce/langs/ko_KR.js",
    scheme: "auto",
    min_height: 420,
    resize: true,
    menubar: false,
    promotion: false,
    plugins:
      "advlist autolink lists link image media codesample table fullscreen " +
      "visualblocks wordcount quickbars template charmap emoticons searchreplace " +
      "preview nonbreaking code",
    toolbar:
      "undo redo | blocks fontfamily fontsize lineheight | bold italic underline strikethrough | " +
      "forecolor backcolor | align | bullist numlist | blockquote hr | " +
      "table image media link codesample charmap emoticons | " +
      "removeformat | preview searchreplace | fullscreen visualblocks | code",
    toolbar_mode: "wrap",
    toolbar_sticky: true,
    statusbar: true,
    block_formats: "본문=p; 제목 1=h1; 제목 2=h2; 제목 3=h3; 제목 4=h4; 제목 5=h5",
    font_formats: FONT_FORMATS,
    font_size_formats: "10px 12px 13px 14px 16px 18px 20px 24px 28px 36px 48px",
    line_height_formats: "1 1.1 1.2 1.3 1.4 1.5 1.6 1.7 1.8 1.9 2",
    content_css: "/static/css/editor.css",
    content_style:
      "body{font-family:'Apple SD Gothic Neo','Malgun Gothic','Segoe UI','Noto Sans KR',sans-serif;}" +
      "td,th{min-width:24px}",
    paste_data_images: true,
    paste_webkit_styles: "none",
    convert_urls: false,
    image_caption: true,
    image_dimensions: true,
    image_advtab: true,
    image_toolbar: "alignleft aligncenter alignright | imagecaption | altcomment",
    table_toolbar: "width height | cellprops rowprops | cellvalign cellbackground cellborder | borderwidth",
    table_appearance_options: true,
    quickbars_selection_toolbar: "bold italic underline | link | removeformat",
    quickbars_insert_toolbar:
      "quickimage quicktable | bold italic | alignleft aligncenter alignright | bullist numlist | blockquote | link",
    entity_encoding: "raw",
    color_map: COLOR_MAP,
    color_cols: 10,
    codesample_languages: [
      { text: "XML/HTML", value: "xml" }, { text: "CSS", value: "css" },
      { text: "JavaScript", value: "javascript" }, { text: "Python", value: "python" },
      { text: "SQL", value: "sql" }, { text: "JSON", value: "json" },
      { text: "Bash", value: "bash" },
    ],
    templates: TEMPLATES,
    template_cdate_classes: "cdate",
    link_default_target: "",
    file_picker_types: "image media",
    images_upload_handler: function (blobInfo, progress) {
      return new Promise(function (resolve, reject) {
        var fd = new FormData();
        fd.append("file", blobInfo.blob(), blobInfo.filename());
        fd.append("page_id", PAGE_ID);
        fd.append("csrf", CSRF_TOKEN);
        var xhr = new XMLHttpRequest();
        xhr.withCredentials = true;
        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable) progress((e.loaded / e.total) * 100);
        };
        xhr.onload = function () {
          if (xhr.status < 200 || xhr.status >= 300) {
            var msg = "업로드 실패 (" + xhr.status + ")";
            try { msg = JSON.parse(xhr.responseText).detail || msg; } catch (e) {}
            reject({ message: msg, remove: true });
            return;
          }
          var json;
          try { json = JSON.parse(xhr.responseText); } catch (e) {
            reject({ message: "서버 응답 이상", remove: true });
            return;
          }
          if (!json.location) { reject({ message: json.detail || "업로드 실패", remove: true }); return; }
          resolve(json.location);
        };
        xhr.onerror = function () { reject({ message: "네트워크 오류", remove: true }); };
        xhr.open("POST", "/api/attachments/upload");
        xhr.setRequestHeader("X-CSRF-Token", CSRF_TOKEN);
        xhr.send(fd);
      });
    },

    setup: function (ed) {
      ed.on("Init", function () {
        ta.style.visibility = "hidden";
        /* iframe 스크롤하면 오버레이 좌표가 어긋남 → 다시 그리기 */
        ed.getDoc().addEventListener("scroll", function () {
          drawResizeHandles();
          removeTableBar();
        });
      });
      ed.on("Submit", function () { ed.save(); });
      ed.on("submit", function () { ed.save(); });
      ed.on("Change", function () {
        var dirty = ed.getContent() !== (ta.value || "");
        document.title = (dirty ? "● " : "") + document.title.replace(/^● /, "");
      });

      /* ── 슬래시 메뉴 ─────────────────────────────── */
      var ITEMS = [
        { k: "본문", d: "일반 문단", ico: "¶", run: function () { block("p"); } },
        { k: "제목 1", d: "큰 제목", ico: "H1", run: function () { block("h1"); } },
        { k: "제목 2", d: "섹션 제목", ico: "H2", run: function () { block("h2"); } },
        { k: "제목 3", d: "소제목", ico: "H3", run: function () { block("h3"); } },
        { k: "불릿 목록", d: "• 목록", ico: "•", run: function () { ed.execCommand("InsertUnorderedList"); } },
        { k: "번호 목록", d: "1. 목록", ico: "1.", run: function () { ed.execCommand("InsertOrderedList"); } },
        { k: "체크 목록", d: "☐ 할 일", ico: "☐", run: function () { ed.insertContent("<ul><li>☐ <br data-mce-bogus=\"1\"/></li></ul>"); } },
        { k: "인용", d: "인용문", ico: "❝", run: function () { block("blockquote"); } },
        { k: "코드 블록", d: "코드", ico: "{ }", run: function () { block("pre"); } },
        { k: "표", d: "3×3 헤더 표", ico: "⊞", run: function () { ed.insertContent(BLANK_TABLE); focusFirstCell(); } },
        { k: "이미지", d: "파일 업로드", ico: "🖼", run: function () { pick("slash-image", "img"); } },
        { k: "파일 추가", d: "첨부 링크", ico: "📎", run: function () { pick("slash-file", "file"); } },
        { k: "링크", d: "URL 링크", ico: "🔗", run: function () { clickBtn(/링크/); } },
        { k: "이모지", d: "이모지 고르기", ico: "🙂", run: function () { clickBtn(/이모지|Emoji/i); } },
        { k: "날짜", d: "오늘 날짜", ico: "📅", run: function () {
            var d = new Date();
            var s = d.getFullYear() + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0");
            ed.insertContent(s + "&nbsp;");
          } },
        { k: "펼침", d: "접었다 펴는 섹션", ico: "▸", run: function () {
            ed.insertContent("<details><summary>펼침 제목</summary><p><br data-mce-bogus=\"1\"/></p></details>");
          } },
        { k: "목차", d: "헤더 목차", ico: "≡", run: function () {
            ed.insertContent("<div class=\"wiki-toc\"></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { k: "상태", d: "색 배지", ico: "◉", run: function () {
            ed.insertContent("<span class=\"wiki-status\">상태</span>&nbsp;");
          } },
        { k: "정보 패널", d: "💡 강조", ico: "💡", run: function () { callout("info", "💡", "정보"); } },
        { k: "주의 패널", d: "⚠️ 강조", ico: "⚠️", run: function () { callout("warn", "⚠️", "주의"); } },
        { k: "팁 패널", d: "✅ 강조", ico: "✅", run: function () { callout("tip", "✅", "팁"); } },
        { k: "멘션", d: "@ 사람", ico: "@", run: function () { openMention(); } },
        { k: "회의록", d: "템플릿", ico: "📝", run: function () { ed.insertContent(TEMPLATES[0].content); } },
        { k: "주간 보고", d: "템플릿", ico: "📊", run: function () { ed.insertContent(TEMPLATES[1].content); } },
        { k: "빈 표 (3×3)", d: "템플릿", ico: "⊞", run: function () { ed.insertContent(TEMPLATES[2].content); focusFirstCell(); } },
        { k: "구분선", d: "가로 줄", ico: "—", run: function () { ed.insertContent("<hr>"); } },
        { k: "하위 페이지", d: "자식 페이지 목록 위젯", ico: "🌿", run: function () {
            ed.insertContent("<div class=\"wiki-children\" data-parent=\"" + PAGE_ID + "\"></div><p><br data-mce-bogus=\"1\"/></p>");
          } },
        { k: "2컬럼 레이아웃", d: "좌우 2칸", ico: "▥", run: function () { cols(2); } },
        { k: "3컬럼 레이아웃", d: "좌우 3칸", ico: "▦", run: function () { cols(3); } },
      ];

      function cols(n) {
        var html = "<div class=\"wiki-columns\">";
        for (var i = 0; i < n; i++) html += "<div class=\"wiki-col\"><p><br data-mce-bogus=\"1\"/></p></div>";
        html += "</div>";
        ed.insertContent(html);
      }

      function block(name) {
        var node = ed.selection.getNode();
        var blk = ed.dom.getParent(node, "H1,H2,H3,H4,H5,P,LI,BLOCKQUOTE,PRE,TD");
        var open = name === "pre" ? "<pre><code>" : name === "blockquote" ? "<blockquote><p>" : "<" + name + ">";
        var close = name === "pre" ? "</code></pre>" : name === "blockquote" ? "</p></blockquote>" : "</" + name + ">";
        if (blk) {
          var rng = ed.dom.createRng();
          rng.selectNode(blk);
          ed.selection.setRng(rng);
        }
        ed.insertContent(open + "<br data-mce-bogus=\"1\"/>" + close);
      }
      function callout(kind, ico, label) {
        ed.insertContent("<div class=\"wiki-callout wiki-" + kind + "\">" + ico + " <p><strong>" + label + "</strong> — </p></div>");
      }
      function focusFirstCell() {
        var tables = ed.dom.select("table", ed.getBody());
        var t = tables[tables.length - 1];
        var td = t && t.querySelector("td,th");
        if (td) {
          var rng = ed.dom.createRng();
          rng.selectNodeContents(td);
          rng.collapse(true);
          ed.selection.setRng(rng);
        }
      }
      function pick(inputId, kind) {
        var input = document.getElementById(inputId);
        if (!input) return;
        input.onchange = function () {
          var f = input.files && input.files[0];
          input.value = "";
          if (!f) return;
          uploadFile(f, function (j) {
            if (kind === "img") ed.insertContent("<img src=\"" + j.location + "\" alt=\"" + (j.filename || "") + "\">");
            else ed.insertContent("<a class=\"file-chip\" href=\"/attachments/" + j.id + "\">📎 " + (j.filename || "파일") + "</a>&nbsp;");
          });
        };
        input.click();
      }
      function clickBtn(re) {
        var b = [].slice.call(ed.container.querySelectorAll(".tox-tbtn")).find(function (x) {
          return re.test(x.title || x.getAttribute("aria-label") || "");
        });
        if (b) b.click();
      }

      /* 슬래시 메뉴 DOM */
      var menu = null, query = "", activeIndex = 0;
      function syncFocusBtns() {
        document.querySelectorAll("[data-focus]").forEach(function (b) {
          var on = document.body.classList.contains("focus");
          if (b.classList.contains("focus-exit")) b.textContent = on ? "✕ 나가기" : "✕";
          else b.textContent = on ? "🎯 포커스 종료" : "🎯 포커스";
        });
      }
      function closeMenu() {
        if (menu) { menu.remove(); menu = null; }
        query = ""; activeIndex = 0;
      }
      function renderMenu(rect) {
        if (!rect || !rect.width) rect = ed.container.getBoundingClientRect();
        if (!menu) {
          menu = document.createElement("div");
          menu.className = "slashmenu";
          ed.container.appendChild(menu);
        }
        var q = query.toLowerCase();
        var rows = ITEMS.filter(function (it) {
          return !q || it.k.toLowerCase().indexOf(q) === 0 || it.k.toLowerCase().indexOf(q) >= 0
            || it.d.toLowerCase().indexOf(q) >= 0;
        }).slice(0, 9);
        if (!rows.length) { closeMenu(); return; }
        menu.innerHTML = "";
        rows.forEach(function (it, i) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "srow" + (i === activeIndex ? " on" : "");
          b.innerHTML = "<span class=\"sico\">" + it.ico + "</span><span class=\"sname\">" + it.k + "</span><span class=\"sdesc\">" + it.d + "</span>";
          b.onmousedown = function (e) { e.preventDefault(); };
          b.onclick = function () { closeMenu(); it.run(); };
          menu.appendChild(b);
        });
        var cont = ed.container.getBoundingClientRect();
        menu.style.left = Math.max(6, rect.left - cont.left) + "px";
        menu.style.top = rect.bottom - cont.top + 6 + "px";
      }
      function openMenu() {
        var rect = ed.selection.getBoundingClientRect();
        if (!rect || !rect.width) rect = ed.container.getBoundingClientRect();
        query = ""; activeIndex = 0;
        renderMenu(rect);
      }
      ed.on("KeyDown", function (e) {
        var ke = e.key;
        if (ke === "Escape" && !menu && document.body.classList.contains("focus")) {
          document.body.classList.remove("focus");
          syncFocusBtns();
          return;
        }
        if (menu) {
          if (ke === "Escape") { closeMenu(); return; }
          if (ke === "ArrowDown") { e.preventDefault(); activeIndex = (activeIndex + 1) % Math.min(9, ITEMS.length); renderMenu(ed.selection.getBoundingClientRect()); return; }
          if (ke === "ArrowUp") { e.preventDefault(); activeIndex = (activeIndex - 1 + 9) % 9; renderMenu(ed.selection.getBoundingClientRect()); return; }
          if (ke === "Enter" || ke === "Tab") {
            var q = query.toLowerCase();
            var rows = ITEMS.filter(function (it) {
              return !q || it.k.toLowerCase().indexOf(q) >= 0 || it.d.toLowerCase().indexOf(q) >= 0;
            }).slice(0, 9);
            if (rows[activeIndex]) { e.preventDefault(); var run = rows[activeIndex].run; closeMenu(); run(); }
            return;
          }
          if (ke === "Backspace") {
            if (query) { query = query.slice(0, -1); renderMenu(ed.selection.getBoundingClientRect()); }
            else closeMenu();
            e.preventDefault();
            return;
          }
          if (ke === " " || ke === "/") { closeMenu(); return; }
          /* 쿼리 글자(한글 IME·ascii·단문자) — 메뉴를 유지하고 input 이벤트가 이어받음.
             예전엔 아무 키나 눌러도 closeMenu()라 목록이 금방 죽었다. */
          if (ke.length <= 2 || ke === "Process" || ke === "229" || ke === "Unidentified") return;
          closeMenu();
        } else if (ke === "/") {
          openMenu();
          e.preventDefault();
        } else if (ke === "@") {
          var node = ed.selection.getNode();
          var txt = ed.selection.getText();
          openMention();
          e.preventDefault();
        }
      });

      /* 입력 문자 캐치 — 한글은 keydown이 아니라 input(insertText)으로 옴.
         getDoc()는 Init 이후에 산다. */
      ed.on("Init", function () {
        ed.getDoc().addEventListener("input", function (ev) {
          if (!menu) return;
          var d = ev.data || "";
          if (!d) return;
          if (d === " ") { closeMenu(); return; }
          query += d;
          activeIndex = 0;
          /* 방금 들어간 글짜 지우기 (쿼리만 남긴다) — 실제 삽입된 글짜일 때만 */
          try {
            var r = ed.selection.getRng();
            if (r.startContainer.nodeType === 3) {
              var txt0 = r.startContainer.textContent;
              var off0 = r.startOffset;
              if (off0 >= d.length && txt0.slice(off0 - d.length, off0) === d) {
                r.setStart(r.startContainer, off0 - d.length);
                r.setEnd(r.startContainer, off0);
                r.deleteContents();
              }
            }
          } catch (e) {}
          renderMenu(ed.selection.getBoundingClientRect());
        });
      });

      /* 멘션 메뉴 */
      var umenu = null;
      function openMention() {
        if (umenu) { umenu.remove(); umenu = null; }
        if (!MEMBER_USERS.length) return;
        umenu = document.createElement("div");
        umenu.className = "slashmenu mention";
        var rect = ed.selection.getBoundingClientRect();
        var cont = ed.container.getBoundingClientRect();
        umenu.style.left = Math.max(6, rect.left - cont.left) + "px";
        umenu.style.top = rect.bottom - cont.top + 6 + "px";
        MEMBER_USERS.forEach(function (u) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "srow";
          b.innerHTML = "<span class=\"sico\">@</span><span class=\"sname\">" + me.name + "</span>";
          b.onmousedown = function (e) { e.preventDefault(); };
          b.onclick = function () {
            umenu.remove(); umenu = null;
            ed.insertContent("<span class=\"mention\">@" + me.name + "</span>&nbsp;");
          };
          umenu.appendChild(b);
        });
        ed.container.appendChild(umenu);
        setTimeout(function () {
          var off = function (ev) {
            if (umenu && !umenu.contains(ev.target)) { umenu.remove(); umenu = null; }
            document.removeEventListener("mousedown", off);
          };
          document.addEventListener("mousedown", off);
        }, 0);
      }

      /* 인라인 코멘트 버블 */
      var bubble = null, pop = null, bubbleTimer = null;
      function hideBubble() {
        if (bubble) { bubble.remove(); bubble = null; }
        if (pop) { pop.remove(); pop = null; }
      }
      function selRanges() {
        var r = ed.selection.getRng();
        var body = ed.getBody();
        var preRng = ed.dom.createRng();
        preRng.selectNodeContents(body);
        preRng.setEnd(r.startContainer, r.startOffset);
        var postRng = ed.dom.createRng();
        postRng.selectNodeContents(body);
        postRng.setStart(r.endContainer, r.endOffset);
        return {
          sel: selText(),
          pre: preRng.toString().slice(-40),
          post: postRng.toString().slice(0, 40),
        };
      }
      function selText() {
        var s = ed.selection;
        try {
          if (s.getRng) return s.getRng().toString();
        } catch (e) {}
        return s.getText ? s.getText() : "";
      }
      ed.on("SelectionChange", function () {
        clearTimeout(bubbleTimer);
        bubbleTimer = setTimeout(function () {
          var sel = ed.selection;
          if (!sel || sel.isCollapsed() || !selText().trim()) { hideBubble(); return; }
          var rect = sel.getBoundingClientRect();
          if (!rect || !rect.width) { hideBubble(); return; }
          var cont = ed.container.getBoundingClientRect();
          var frE = document.querySelector(".tox-edit-area__iframe");
          var frB = frE ? frE.getBoundingClientRect() : { x: 0, y: 0 };
          if (!bubble) {
            bubble = document.createElement("button");
            bubble.type = "button";
            bubble.className = "inline-bubble";
            bubble.textContent = "💬";
            bubble.title = "인라인 코멘트";
            bubble.style.position = "absolute";
            ed.container.appendChild(bubble);
          }
          bubble.style.left = frB.x + rect.right - cont.left + 8 + "px";
          bubble.style.top = frB.y + rect.bottom - cont.top - 6 + "px";
          bubble.onclick = function () {
            if (pop) { pop.remove(); pop = null; return; }
            var info = selRanges();
            pop = document.createElement("div");
            pop.className = "inline-pop";
            pop.innerHTML =
              "<q>" + info.sel.slice(0, 60) + "</q>" +
              "<textarea rows=\"2\" placeholder=\"코멘트\"></textarea>" +
              "<div><button type=\"button\" class=\"iccancel\">취소</button>" +
              "<button type=\"button\" class=\"icok\">등록</button></div>";
            pop.style.left = bubble.style.left;
            pop.style.position = "absolute";
            pop.style.top = frB.y + rect.bottom - cont.top + 10 + "px";
            ed.container.appendChild(pop);
            var ta2 = pop.querySelector("textarea");
            ta2.focus();
            pop.querySelector(".iccancel").onclick = function () { pop.remove(); pop = null; };
            pop.querySelector(".icok").onclick = function () {
              var body2 = ta2.value.trim();
              if (!body2) { ta2.focus(); return; }
              fetch("/pages/" + PAGE_ID + "/inline-comments", {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/x-www-form-urlencoded", "X-CSRF-Token": CSRF_TOKEN },
                body: "anchor_before=" + encodeURIComponent(info.pre) +
                      "&anchor_after=" + encodeURIComponent(info.post) +
                      "&anchor_selected=" + encodeURIComponent(info.sel) +
                      "&body=" + encodeURIComponent(body2),
              }).then(function (r) { return r.json(); }).then(function (j) {
                if (j.ok) {
                  var rng = ed.selection.getRng();
                  try {
                    var span = ed.dom.create("span", { class: "inline-mark", "data-mark": j.id });
                    rng.surroundContents(span);
                  } catch (e) {}
                }
                hideBubble();
              });
            };
          };
        }, 220);
      });

      /* ── 이미지 리사이즈 핸들 (컨플루언스식) ── */
      var handleWrap = null;
      function selectedImage() {
        var n = ed.selection.getNode();
        if (!n) return null;
        if (n.nodeName === "IMG") return n;
        if (n.querySelector) { var inner = n.querySelector("img"); if (inner) return inner; }
        return null;
      }
      function removeResizeHandles() { if (handleWrap) { handleWrap.remove(); handleWrap = null; } }
      function drawResizeHandles() {
        var img = selectedImage();
        removeResizeHandles();
        if (!img) return;
        var r = img.getBoundingClientRect();
        if (!r.width) return;
        var cont = ed.container.getBoundingClientRect();
        var frEl = document.querySelector(".tox-edit-area__iframe");
        var fr = frEl ? frEl.getBoundingClientRect() : { x: 0, y: 0 };
        handleWrap = document.createElement("div");
        handleWrap.className = "resize-overlay";
        handleWrap.style.position = "absolute";
        handleWrap.style.left = fr.x + r.left - cont.left + "px";
        handleWrap.style.top = fr.y + r.top - cont.top + "px";
        handleWrap.style.width = r.width + "px";
        handleWrap.style.height = r.height + "px";
        var chip = document.createElement("div");
        chip.className = "resize-chip";
        chip.textContent = Math.round(r.width) + "×" + Math.round(r.height);
        handleWrap.appendChild(chip);
        var spots = [
          ["nw", 0, 0, "nwse"], ["ne", 1, 0, "nesw"],
          ["sw", 0, 1, "nesw"], ["se", 1, 1, "nwse"],
          ["e", 1, 0.5, "ew"], ["s", 0.5, 1, "ns"],
        ];
        spots.forEach(function (s) {
          var h = document.createElement("div");
          h.className = "resize-handle resize-handle-" + s[0];
          h.style.left = s[1] * 100 + "%";
          h.style.top = s[2] * 100 + "%";
          h.addEventListener("mousedown", function (me) {
            me.preventDefault();
            me.stopPropagation();
            var w0 = img.width || r.width, h0 = img.height || r.height;
            var sx = me.clientX, sy = me.clientY;
            /* 마우스가 iframe 위로 가면 호스트 document가 못 받음 → 양쪽 다 리슨 */
            var docs = [document];
            try { docs.push(ed.getDoc()); } catch (e) {}
            function mv(mo) {
              window.__mv = (window.__mv || 0) + 1;
              var nw = Math.max(40, w0 + (mo.clientX - sx));
              var nh = Math.max(30, h0 + (mo.clientY - sy));
              if (s[0] === "e") nh = h0;
              else if (s[0] === "s") nw = Math.round(nh * (w0 / h0));
              else nh = Math.round(nw * (h0 / h0 === 0 ? 1 : w0 / h0 ? h0 / w0 : 1));
              if (s[0] === "nw" || s[0] === "sw" || s[0] === "ne" || s[0] === "se") nh = Math.round(nw * (h0 / w0));
              ed.dom.setAttrib(img, "width", Math.round(nw) + "px");
              ed.dom.setAttrib(img, "height", Math.round(nh) + "px");
              chip.textContent = Math.round(nw) + "×" + Math.round(nh);
            }
            function up() {
              docs.forEach(function (d) {
                d.removeEventListener("mousemove", mv);
                d.removeEventListener("mouseup", up);
              });
              ed.nodeChanged();
              drawResizeHandles();
            }
            docs.forEach(function (d) {
              d.addEventListener("mousemove", mv);
              d.addEventListener("mouseup", up);
            });
          });
          handleWrap.appendChild(h);
        });
        ed.container.appendChild(handleWrap);
      }
      ed.on("NodeChange", drawResizeHandles);
      ed.on("SelectionChange", drawResizeHandles);
      ed.on("SetContent", drawResizeHandles);

      /* ── 표 셀 병합/분할 컨텍스트 바 ── */
      var tableBar = null;
      function removeTableBar() { if (tableBar) { tableBar.remove(); tableBar = null; } }
      function cellGrid(table) {
        var trs = ed.dom.select("tr", table);
        var rows = trs.map(function (tr) {
          return { tr: tr, cells: [].slice.call(tr.children).filter(function (c) {
            return c.nodeName === "TD" || c.nodeName === "TH"; }) };
        });
        var cover = rows.map(function () { return {}; });
        rows.forEach(function (row, ri) {
          var col = 0;
          row.cells.forEach(function (c, i) {
            var cs = parseInt(c.getAttribute("colspan") || "1", 10);
            var rs = parseInt(c.getAttribute("rowspan") || "1", 10);
            for (var dr = 0; dr < rs; dr++) {
              var rr = ri + dr;
              if (!cover[rr]) cover[rr] = {};
              for (var dc = 0; dc < cs; dc++) {
                cover[rr][col + dc] = { row: ri, el: c, top: dr === 0 && dc === 0 };
              }
            }
            col += cs;
          });
        });
        return { rows: rows, cover: cover };
      }
      function selectedCells() {
        var rng = ed.selection.getRng();
        var s = ed.dom.getParent(rng.startContainer, "td,th");
        var f = ed.dom.getParent(rng.endContainer, "td,th");
        if (!s || !f) return null;
        var table = ed.dom.getParent(s, "table");
        if (!table || ed.dom.getParent(f, "table") !== table) return null;
        var g = cellGrid(table);
        function rc(el) {
          for (var ri = 0; ri < g.rows.length; ri++) {
            for (var ci = 0; ci < 80; ci++) {
              var cv = g.cover[ri] && g.cover[ri][ci];
              if (cv && cv.el === el) return { r: ri, c: ci };
            }
          }
          return null;
        }
        var a = rc(s), b = rc(f);
        if (!a || !b) return null;
        var r0 = Math.min(a.r, b.r), r1 = Math.max(a.r, b.r);
        var c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c);
        var covered = [];
        for (var ri = r0; ri <= r1; ri++) {
          for (var ci = c0; ci <= c1; ci++) {
            var cv = g.cover[ri] && g.cover[ri][ci];
            if (cv && covered.indexOf(cv.el) < 0) covered.push(cv.el);
          }
        }
        var firstEl = null;
        for (var ri2 = r0; ri2 <= r1 && !firstEl; ri2++) {
          for (var ci2 = c0; ci2 <= c1; ci2++) {
            var cv2 = g.cover[ri2] && g.cover[ri2][ci2];
            if (cv2 && cv2.top) { firstEl = cv2.el; break; }
          }
        }
        return { table: table, g: g, r0: r0, r1: r1, c0: c0, c1: c1,
                 first: firstEl || covered[0], covered: covered };
      }
      function mergeCells(sel) {
        var first = sel.first;
        first.setAttribute("colspan", sel.c1 - sel.c0 + 1);
        first.setAttribute("rowspan", sel.r1 - sel.r0 + 1);
        sel.covered.forEach(function (el) {
          if (el !== first && el.parentNode) el.parentNode.removeChild(el);
        });
        ed.nodeChanged();
        removeTableBar();
      }
      function splitCells(sel) {
        var first = sel.first;
        var c = parseInt(first.getAttribute("colspan") || "1", 10);
        var rs = parseInt(first.getAttribute("rowspan") || "1", 10);
        first.setAttribute("colspan", 1);
        first.setAttribute("rowspan", 1);
        for (var ri = sel.r0; ri <= sel.r1; ri++) {
          var row = sel.g.rows[ri];
          var acc = 0, pos = row.cells.length;
          for (var i = 0; i < row.cells.length; i++) {
            var cc = row.cells[i];
            var w = parseInt(cc.getAttribute("colspan") || "1", 10);
            if (acc + w > sel.c0) { pos = i; break; }
            acc += w;
          }
          var need = ri === sel.r0 ? c - 1 : c;
          for (var k = 0; k < need; k++) {
            var td = ed.dom.create("td", {}, ed.dom.create("br", null, ""));
            row.tr.insertBefore(td, row.cells[pos] || null);
            row.cells.splice(pos, 0, td);
          }
        }
        ed.nodeChanged();
        removeTableBar();
      }
      function mkBtn(label, fn, title) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        if (title) b.title = title;
        b.onmousedown = function (e) { e.preventDefault(); };
        b.onclick = function () { fn(); };
        return b;
      }
      function clearDragSel() {
        ed.getBody().querySelectorAll(".drag-sel").forEach(function (el) { el.classList.remove("drag-sel"); });
      }
      function rcOf(g, el) {
        for (var ri = 0; ri < g.rows.length; ri++) {
          for (var ci = 0; ci < 80; ci++) {
            var cv = g.cover[ri] && g.cover[ri][ci];
            if (cv && cv.el === el) return { r: ri, c: ci };
          }
        }
        return null;
      }
      function selFromRect(table, g, a, b) {
        var r0 = Math.min(a.r, b.r), r1 = Math.max(a.r, b.r);
        var c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c);
        var covered = [];
        for (var ri = r0; ri <= r1; ri++) {
          for (var ci = c0; ci <= c1; ci++) {
            var cv = g.cover[ri] && g.cover[ri][ci];
            if (cv && covered.indexOf(cv.el) < 0) covered.push(cv.el);
          }
        }
        var first = null;
        for (var r2 = r0; r2 <= r1 && !first; r2++) {
          for (var c2 = c0; c2 <= c1; c2++) {
            var cv2 = g.cover[r2] && g.cover[r2][c2];
            if (cv2 && cv2.top) { first = cv2.el; break; }
          }
        }
        return { table: table, g: g, r0: r0, r1: r1, c0: c0, c1: c1,
                 first: first || covered[0], covered: covered };
      }
      function equalizeColumns(sel) {
        var ncols = 0;
        sel.g.cover.forEach(function (row) {
          Object.keys(row).forEach(function (k) { ncols = Math.max(ncols, Number(k) + 1); });
        });
        for (var ci = 0; ci < ncols; ci++) {
          var w = 0;
          for (var ri = 0; ri < sel.g.rows.length; ri++) {
            var cv = sel.g.cover[ri] && sel.g.cover[ri][ci];
            if (cv && cv.top) w = Math.max(w, cv.el.getBoundingClientRect().width);
          }
          if (!w) continue;
          for (var rj = 0; rj < sel.g.rows.length; rj++) {
            var cv2 = sel.g.cover[rj] && sel.g.cover[rj][ci];
            if (cv2) cv2.el.style.width = Math.round(w) + "px";
          }
        }
        ed.nodeChanged();
        removeTableBar();
      }
      function setCellBg(sel, color) {
        sel.covered.forEach(function (el) {
          if (color) el.style.backgroundColor = color;
          else el.style.backgroundColor = "";
        });
        ed.nodeChanged();
        removeTableBar();
      }
      function addRow(sel, below) {
        var g = sel.g;
        var ref = below ? g.rows[g.rows.length - 1] : g.rows[0];
        var tr = ed.dom.create("tr", {}, ed.dom.create("br", null, ""));
        for (var i = 0; i < ref.cells.length; i++) {
          tr.appendChild(ed.dom.create("td", {}, ed.dom.create("br", null, "")));
        }
        ref.tr.parentNode.insertBefore(tr, below ? ref.tr.nextSibling : ref.tr);
        ed.nodeChanged();
        removeTableBar();
      }
      function addCol(sel, right) {
        sel.g.rows.forEach(function (row) {
          var ref = right ? row.cells[row.cells.length - 1] : row.cells[0];
          var td = ed.dom.create("td", {}, ed.dom.create("br", null, ""));
          ref.parentNode.insertBefore(td, right ? ref.nextSibling : ref);
        });
        ed.nodeChanged();
        removeTableBar();
      }
      var BG_COLORS = ["#e9f2ff", "#e3fced", "#fff0b3", "#ffebe6", "#f4f5f7"];
      function renderBar(sel) {
        var c = parseInt(sel.first.getAttribute("colspan") || "1", 10);
        var rs = parseInt(sel.first.getAttribute("rowspan") || "1", 10);
        var canMerge = sel.covered.length >= 2;
        var canSplit = c > 1 || rs > 1;
        var r = sel.first.getBoundingClientRect();
        var cont = ed.container.getBoundingClientRect();
        var frEl = document.querySelector(".tox-edit-area__iframe");
        var fr = frEl ? frEl.getBoundingClientRect() : { x: 0, y: 0 };
        tableBar = document.createElement("div");
        tableBar.className = "table-bar";
        tableBar.style.position = "absolute";
        tableBar.style.left = Math.max(4, fr.x + r.left - cont.left) + "px";
        tableBar.style.top = Math.max(4, fr.y + r.top - cont.top - 34) + "px";
        tableBar.appendChild(mkBtn("⇔", function () { equalizeColumns(sel); }, "컬럼 너비 동일하게"));
        tableBar.appendChild(mkBtn("＋행", function () { addRow(sel, true); }, "행 아래 추가"));
        tableBar.appendChild(mkBtn("＋열", function () { addCol(sel, true); }, "열 오른쪽 추가"));
        if (canMerge) {
          tableBar.appendChild(mkBtn("▦ 병합 (" + sel.covered.length + "칸)", function () { mergeCells(sel); }));
        }
        if (canSplit) {
          tableBar.appendChild(mkBtn("▤ 분할", function () { splitCells(sel); }));
        }
        var sw = document.createElement("span");
        sw.className = "bar-swatches";
        BG_COLORS.forEach(function (col) {
          var s = document.createElement("button");
          s.type = "button";
          s.className = "bar-sw";
          s.style.background = col;
          s.title = "배경색 " + col;
          s.onmousedown = function (e) { e.preventDefault(); };
          s.onclick = function () { setCellBg(sel, col); };
          sw.appendChild(s);
        });
        var s0 = document.createElement("button");
        s0.type = "button";
        s0.className = "bar-sw bar-sw-none";
        s0.textContent = "∅";
        s0.title = "배경색 지우기";
        s0.onmousedown = function (e) { e.preventDefault(); };
        s0.onclick = function () { setCellBg(sel, ""); };
        sw.appendChild(s0);
        tableBar.appendChild(sw);
        ed.container.appendChild(tableBar);
      }
      function showTableBar() {
        var sel = selectedCells();
        window.__lastSc = sel ? { covered: sel.covered.length, c0: sel.c0, c1: sel.c1 } : null;
        removeTableBar();
        clearDragSel();
        if (!sel || !sel.first) return;
        renderBar(sel);
      }
      /* ── 표 호버 ＋ 존 (행/열 추가) ── */
      var zones = null, hoverTable = null, zoneTimer = null;
      function removeZones() {
        if (zones) { zones.forEach(function (z) { z.remove(); }); zones = null; }
      }
      function frameXY(rect) {
        var cont = ed.container.getBoundingClientRect();
        var frEl = document.querySelector(".tox-edit-area__iframe");
        var fr = frEl ? frEl.getBoundingClientRect() : { x: 0, y: 0 };
        return { x: fr.x + rect.left - cont.left, y: fr.y + rect.top - cont.top };
      }
      function drawZones() {
        removeZones();
        if (!hoverTable || !ed.getBody().contains(hoverTable)) return;
        var g = cellGrid(hoverTable);
        if (!g.rows.length) return;
        zones = [];
        function plus(left, top, fn, title) {          var b = document.createElement("button");
          b.type = "button";
          b.className = "table-zone";
          b.textContent = "+";
          b.title = title;
          var p = frameXY({ left: left, top: top });
          b.style.position = "absolute";
          b.style.left = p.x + "px";
          b.style.top = p.y + "px";
          b.onmousedown = function (e) { e.preventDefault(); };
          b.onclick = function () { fn(); drawZones(); };
          ed.container.appendChild(b);
          zones.push(b);
        }
        g.rows.forEach(function (row) {
          var c = row.cells[row.cells.length - 1];
          if (!c) return;
          var r = c.getBoundingClientRect();
          plus(r.right + 3, r.top + r.height / 2 - 10,
            function () { addRow({ g: g, covered: [c] }, true); }, "행 아래 추가");
        });
        var last = g.rows[g.rows.length - 1];
        var tb = last.tr.getBoundingClientRect();
        Object.keys(g.cover[g.rows.length - 1] || {}).map(Number).sort().forEach(function (ci) {
          var cv = g.cover[g.rows.length - 1][ci];
          var r = cv.el.getBoundingClientRect();
          plus(r.left + r.width / 2 - 10, tb.bottom + 3,
            function () { addCol({ g: g }, true); }, "열 오른쪽 추가");
        });
      }
      function scheduleZones() {
        clearTimeout(zoneTimer);
        zoneTimer = setTimeout(drawZones, 140);
      }
      /* ── 셀 드래그 선택 → 바 ── */
      var dragAnchor = null;
      ed.on("Init", function () {
        var doc = ed.getDoc();
        doc.addEventListener("mousedown", function (ev) {
          var td = ev.target.closest && ev.target.closest("td,th");
          if (!td) { dragAnchor = null; return; }
          var table = ed.dom.getParent(td, "table");
          if (!table) { dragAnchor = null; return; }
          dragAnchor = { table: table, g: cellGrid(table), a: rcOf(cellGrid(table), td) };
        });
        doc.addEventListener("mousemove", function (ev) {
          /* 호버 존 */
          var t = ev.target.closest && ev.target.closest("table");
          if (t) { hoverTable = t; scheduleZones(); }
          else if (!ev.relatedTarget || !ev.relatedTarget.closest || !ev.relatedTarget.closest("table")) {
            hoverTable = null;
            removeZones();
          }
          /* 드래그 선택 */
          if (!dragAnchor) return;
          var td2 = ev.target.closest && ev.target.closest("td,th");
          if (!td2 || ed.dom.getParent(td2, "table") !== dragAnchor.table) return;
          var b = rcOf(dragAnchor.g, td2);
          if (!b || !dragAnchor.a) return;
          var sel = selFromRect(dragAnchor.table, dragAnchor.g, dragAnchor.a, b);
          clearDragSel();
          sel.covered.forEach(function (el) { el.classList.add("drag-sel"); });
          removeTableBar();
          renderBar(sel);
        });
        doc.addEventListener("mouseup", function () { dragAnchor = null; });
      });
      ed.on("SelectionChange", function () {
        clearTimeout(showTableBar.timer);
        showTableBar.timer = setTimeout(showTableBar, 260);
      });
      window.__showTableBar = showTableBar;
      ed.on("NodeChange", function () {
        clearTimeout(showTableBar.timer);
        showTableBar.timer = setTimeout(showTableBar, 260);
      });
      /* ── 전체 펼침/접기 (에디터·뷰 공통, 위키 js가 호스트+iframe 둘 다 만짐) ── */
      var origRemoveTableBar = removeTableBar;
      removeTableBar = function () { origRemoveTableBar(); clearDragSel(); };

      /* ── 드래프트 설정 창: 끌기 + 접기 ── */
      var card = document.querySelector("[data-draft-card]");
      if (card) {
        var handle = card.querySelector("[data-drag-handle]");
        var toggle = card.querySelector("[data-draft-toggle]");
        var dx0 = 0, dy0 = 0, dragging = false;
        handle.addEventListener("mousedown", function (me) {
          window.__dd = (window.__dd || 0) + 1;
          dragging = true;
          dx0 = me.clientX;
          dy0 = me.clientY;
          me.preventDefault();
        });
        document.addEventListener("mousemove", function (me) {
          if (dragging) window.__dm = (window.__dm || 0) + 1;
          if (!dragging) return;
          card.style.left = (me.clientX - dx0) + "px";
          card.style.top = (me.clientY - dy0) + "px";
        });
        document.addEventListener("mouseup", function () { dragging = false; });
        toggle.addEventListener("click", function () {
          var on = card.classList.toggle("draft-collapsed");
          toggle.textContent = on ? "⤓" : "✕";
          toggle.title = on ? "펼치기" : "접기";
        });
      }

    },
  });
})();
