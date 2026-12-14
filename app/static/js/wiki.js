/* ── 위키 공통 JS — 메뉴/트리/정렬/확인/복사/플래시 ── */
(function () {
  "use strict";
  var CSRF_TOKEN = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";

  /*유저 메뉴 토글*/
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-user-menu-btn]");
    if (btn) {
      btn.parentElement.classList.toggle("open");
      return;
    }
    if (!e.target.closest("[data-user-menu]")) {
      document.querySelectorAll("[data-user-menu].open").forEach(function (m) {
        m.classList.remove("open");
      });
    }
  });

  /*상단 스페이스 셀렉터*/
  document.querySelectorAll("[data-space-switch]").forEach(function (sel) {
    sel.addEventListener("change", function () {
      if (sel.value) location.href = sel.value;
    });
  });

  /*트리: 하위 페이지 만들기*/
  document.querySelectorAll("[data-child]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      var host = b.closest("[data-space-key]");
      var key = host ? host.dataset.spaceKey : "";
      if (key) location.href = "/spaces/" + key + "/pages/new?parent=" + b.dataset.child;
    });
  });

  /*트리: 위/아래 정렬 (hidden form POST)*/
  document.querySelectorAll("[data-reorder]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      var f = document.createElement("form");
      f.method = "post";
      f.action = "/pages/" + b.dataset.reorder + "/reorder";
      f.innerHTML =
        '<input type="hidden" name="csrf" value="' + CSRF_TOKEN + '">' +
        '<input type="hidden" name="direction" value="' + b.dataset.dir + '">';
      document.body.appendChild(f);
      f.submit();
    });
  });

  /*확인 다이얼로그 폼*/
  document.querySelectorAll("form[data-confirm]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      if (!window.confirm(f.dataset.confirm)) e.preventDefault();
    });
  });

  /*링크 복사*/
  document.querySelectorAll("[data-copy-url]").forEach(function (b) {
    b.addEventListener("click", function () {
      var label = b.dataset.copyLabel || "링크 복사";
      var done = function () {
        var old = b.textContent;
        b.textContent = "✓ 복사됨";
        setTimeout(function () { b.textContent = old || label; }, 1300);
      };
      if (navigator.clipboard) {
        navigator.clipboard.writeText(b.dataset.copyUrl).then(done, done);
      } else {
        done();
      }
    });
  });

  /*플래시 자동 페이드*/
  setTimeout(function () {
    document.querySelectorAll("[data-flash]").forEach(function (f) {
      f.classList.add("fade");
      setTimeout(function () { f.remove(); }, 600);
    });
  }, 4200);

  /*에디터 전: 숨긴 textarea 복원(tinymce 실패해도 저장 가능하게)*/
  window.addEventListener("pageshow", function () {
    var ta = document.getElementById("body");
    if (ta) ta.style.visibility = "hidden";
  });

  /* ── 행/페이지 메뉴 ────────────────────────────── */
  function syncFocusBtns() {
    var on = document.body.classList.contains("focus");
    document.querySelectorAll("[data-focus]").forEach(function (b) {
      if (b.classList.contains("focus-exit")) b.textContent = on ? "✕ 나가기" : "✕";
      else b.textContent = on ? "🎯 포커스 종료" : "🎯 포커스";
    });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && document.body.classList.contains("focus")) {
      document.body.classList.remove("focus");
      syncFocusBtns();
    }
  });

  function postForm(action, fields, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    var f = document.createElement("form");
    f.method = "post";
    f.action = action;
    f.innerHTML =
      '<input type="hidden" name="csrf" value="' + CSRF_TOKEN + '">' +
      Object.keys(fields).map(function (k) {
        return '<input type="hidden" name="' + k + '" value="' + String(fields[k]).replace(/"/g, "&quot;") + '">';
      }).join("");
    document.body.appendChild(f);
    f.submit();
  }

  var moveCache = null;
  function fillMoveParent(modal, pageId, spaceKey) {
    var spaceSel = modal.querySelector("[data-move-space]");
    var parentSel = modal.querySelector("[data-move-parent]");
    var build = function () {
      parentSel.innerHTML = '<option value="">— 트리 루트 —</option>';
      (moveCache || []).forEach(function (sp) {
        var og = document.createElement("optgroup");
        og.label = sp.icon + " " + sp.name;
        sp.pages.forEach(function (p) {
          if (String(p.id) === String(pageId)) return;
          var o = document.createElement("option");
          o.value = p.id;
          o.textContent = "— ".repeat(p.depth) + p.title;
          og.appendChild(o);
        });
        parentSel.appendChild(og);
      });
    };
    fetch("/api/spaces-pages.json").then(function (r) { return r.json(); }).then(function (data) {
      moveCache = data;
      if (spaceKey) {
        var hit = data.find(function (s) { return s.key === spaceKey; });
        if (hit) spaceSel.value = hit.id;
      }
      build();
    });
  }

  /* ── 포커스/사이드바 토글 ── */
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-side-toggle]")) {
      document.body.classList.toggle("side-collapsed");
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    document.body.classList.toggle("side-collapsed");
  });

  document.addEventListener("click", function (e) {
    var fb = e.target.closest("[data-focus]");
    if (fb) {
      document.body.classList.toggle("focus");
      syncFocusBtns();
      return;
    }
    var mb = e.target.closest("[data-menu-wrap-btn], .tree-btn.menu");
    if (mb) {
      var rm = mb.closest("[data-menu-wrap]");
      var was = rm.classList.contains("open");
      document.querySelectorAll("[data-menu-wrap].open").forEach(function (x) { x.classList.remove("open"); });
      if (!was) rm.classList.add("open");
      e.preventDefault();
      return;
    }
    if (!e.target.closest("[data-menu-wrap]")) {
      document.querySelectorAll("[data-menu-wrap].open").forEach(function (x) { x.classList.remove("open"); });
    }
    var mc = e.target.closest("[data-modal-close]");
    if (mc) { mc.closest(".modal").hidden = true; return; }
    if (e.target.classList && e.target.classList.contains("modal")) e.target.hidden = true;

    var pi = e.target.closest("[data-pageinfo]");
    if (pi) {
      var mi = document.querySelector('.modal[data-modal="info"]');
      if (mi) mi.hidden = false;
      return;
    }
    var rs = e.target.closest("[data-restrict]");
    if (rs) {
      var mr = document.querySelector('.modal[data-modal="restrict"]');
      if (mr) mr.hidden = false;
      return;
    }
    var mv = e.target.closest("[data-move]");
    if (mv) {
      var mm = document.querySelector('.modal[data-modal="move"]');
      if (mm) {
        mm.hidden = false;
        fillMoveParent(mm, mv.dataset.move, (mv.closest("[data-space-key]") || {}).dataset && mv.closest("[data-space-key]").dataset.spaceKey);
      }
      return;
    }
    var ren = e.target.closest("[data-rename]");
    if (ren) {
      var row = ren.closest(".tree-row");
      var inp = row && row.querySelector("input.rename");
      if (inp) {
        var link = row.querySelector("a.tree-title");
        if (link) link.hidden = true;
        inp.hidden = false;
        inp.focus();
        inp.select();
        var done = false;
        inp.onkeydown = function (ev) {
          if (ev.key === "Enter") { ev.preventDefault(); done = true; postForm("/pages/" + ren.dataset.rename + "/rename", { title: inp.value }); }
          if (ev.key === "Escape") { done = true; inp.hidden = true; if (link) link.hidden = false; }
        };
        inp.onblur = function () { if (!done) { done = true; postForm("/pages/" + ren.dataset.rename + "/rename", { title: inp.value }); } };
      }
      return;
    }
    var cp = e.target.closest("[data-copy]");
    if (cp) { postForm("/pages/" + cp.dataset.copy + "/copy", {}); return; }
    var dl = e.target.closest("[data-del]");
    if (dl) {
      postForm("/pages/" + dl.dataset.del + "/delete", {},
        "페이지와 하위 페이지·버전·코멘트·첨부를 다 지울까요?");
      return;
    }
    var nb = e.target.closest(".notif-item");
    if (nb) {
      try {
        var sp = new URLSearchParams({ nid: notif.dataset.notif, csrf: CSRF_TOKEN });
        navigator.sendBeacon(
          "/notifications/read",
          new Blob([sp.toString()], { type: "application/x-www-form-urlencoded" })
        );
      } catch (e2) {}
      return;
    }
    var rb = e.target.closest("[data-reply-for]");
    if (rb) {
      var cm = rb.closest(".comment");
      var rf = cm && cm.querySelector(":scope > .comment-body > .reply-form");
      if (rf) {
        rf.hidden = !rf.hidden;
        if (!rf.hidden) rf.querySelector("textarea").focus();
      }
      return;
    }
    var ji = e.target.closest("[data-jump-mark]");
    if (ji) {
      var span = document.querySelector('.inline-mark[data-mark="' + ji.dataset.jumpMark + '"], .inline-mark[data-mark="' + ji.getAttribute("data-jump-mark") + '"]');
      if (!span) span = document.querySelector('[data-mark="' + ji.dataset.jumpMark + '"]');
      if (span) {
        span.scrollIntoView({ block: "center", behavior: "smooth" });
        span.classList.add("inline-mark-flash");
        setTimeout(function () { span.classList.remove("inline-mark-flash"); }, 1500);
      }
      return;
    }
    var tb = e.target.closest("[data-tree]");
    if (tb) {
      var panel = tb.closest(".sidebar-tree");
      panel.querySelectorAll("details").forEach(function (d) { d.open = tb.dataset.tree === "open"; });
    }
  });

  /* ── 트리 필터 ─────────────────────────────────── */
  document.addEventListener("input", function (e) {
    var fi = e.target.closest(".tree-filter");
    if (!fi) return;
    var panel = fi.closest(".sidebar-tree");
    var q = fi.value.trim().toLowerCase();
    panel.querySelectorAll("li.tree-node").forEach(function (li) {
      var t = li.querySelector(".tree-title");
      var hit = !q || (t && t.textContent.toLowerCase().indexOf(q) >= 0);
      li.classList.toggle("hide", !!q && !hit);
      if (q) {
        var d = li.querySelector("details");
        if (d) d.open = !!q;
      }
    });
  });

  /* ── 트리 드래그앤드롭 (이동/정렬) ───────────────── */
  var dragId = null;
  function clearZones() {
    document.querySelectorAll(".tree-row.drop-before, .tree-row.drop-after, .tree-row.drop-inside")
      .forEach(function (r) { r.classList.remove("drop-before", "drop-after", "drop-inside"); });
    document.querySelectorAll("li.tree-node.dragging").forEach(function (l) { l.classList.remove("dragging"); });
  }
  document.addEventListener("dragstart", function (e) {
    var li = e.target.closest("li.tree-node[draggable]");
    if (!li) return;
    dragId = li.dataset.page;
    li.classList.add("dragging");
    try {
      e.dataTransfer.setData("text/plain", dragId);
      e.dataTransfer.effectAllowed = "move";
    } catch (err) {}
  });
  document.addEventListener("dragend", clearZones);
  document.addEventListener("dragover", function (e) {
    var row = e.target.closest(".tree-row");
    if (!row || !dragId) return;
    if (row.dataset.row === dragId) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = "move"; } catch (err) {}
    var r = row.getBoundingClientRect();
    var off = (e.clientY - r.top) / r.height;
    var pos = off < 0.3 ? "before" : off > 0.7 ? "after" : "inside";
    clearZones();
    row.classList.add("drop-" + pos);
  });
  document.addEventListener("drop", function (e) {
    var row = e.target.closest(".tree-row");
    if (!row || !dragId) return;
    e.preventDefault();
    var pos = row.classList.contains("drop-inside") ? "inside"
      : row.classList.contains("drop-after") ? "after" : "before";
    var sib = row.dataset.row;
    clearZones();
    postForm("/pages/" + dragId + "/reorder-to", { sibling_id: sib, pos: pos });
    dragId = null;
  });

  /* ── 위젯: 하위 페이지 목록 (뷰 + 에디터 iframe) ── */
  function fillChildrenIn(root) {
    root.querySelectorAll(".wiki-children").forEach(function (el) {
      if (el.dataset.filled) return;
      el.dataset.filled = "1";
      var pid = el.dataset.parent;
      if (!pid || pid === "0") {
        el.innerHTML = "<span class=\"muted\">저장하면 하위 페이지가 목록으로 나와요.</span>";
        return;
      }
      fetch("/pages/" + pid + "/children.json", { credentials: "same-origin" })
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (rows) {
          if (!rows.length) { el.innerHTML = "<span class=\"muted\">하위 페이지가 없어요.</span>"; return; }
          el.innerHTML = "<b class=\"wc-title\">🌿 하위 페이지</b><ul>" + rows.map(function (p) {
            return "<li>" + p.icon + " <a href=\"/pages/" + p.id + "\">" + p.title + "</a></li>";
          }).join("") + "</ul>";
        })
        .catch(function () {});
    });
  }
  function fillChildren() {
    fillChildrenIn(document);
    var fr = document.querySelector(".tox-edit-area__iframe");
    if (fr && fr.contentDocument) fillChildrenIn(fr.contentDocument);
  }
  /* ── 전체 펼침/접기 ── */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-expand]");
    if (!b) return;
    window.__ex = (window.__ex || 0) + 1;
    var open = b.dataset.expand === "open";
    document.querySelectorAll("details").forEach(function (d) { d.open = open; });
    var fr = document.querySelector(".tox-edit-area__iframe");
    if (fr && fr.contentDocument) {
      fr.contentDocument.querySelectorAll("details").forEach(function (d) { d.open = open; });
    }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fillChildren);
  else fillChildren();
  var edPoll = setInterval(function () {
    if (window.tinymce && tinymce.get && tinymce.get("body")) { fillChildren(); }
  }, 900);
  setTimeout(function () { clearInterval(edPoll); }, 15000);
})();
