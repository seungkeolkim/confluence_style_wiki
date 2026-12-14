/* ── 위키 공통 JS — 메뉴/트리/정렬/확인/복사/플래시 ── */
(function () {
  "use strict";
  var CSRF_TOKEN = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";

  /*유저 메뉴 토글*/
  document.addEventListener("click", function (event) {
    var menu_button = event.target.closest("[data-user-menu-btn]");
    if (menu_button) {
      menu_button.parentElement.classList.toggle("open");
      return;
    }
    if (!event.target.closest("[data-user-menu]")) {
      document.querySelectorAll("[data-user-menu].open").forEach(function (m) {
        m.classList.remove("open");
      });
    }
  });

  /*상단 스페이스 셀렉터*/
  document.querySelectorAll("[data-space-switch]").forEach(function (select_element) {
    select_element.addEventListener("change", function () {
      if (select_element.value) location.href = select_element.value;
    });
  });

  /*트리: 하위 페이지 만들기*/
  document.querySelectorAll("[data-child]").forEach(function (button) {
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      var host = button.closest("[data-space-key]");
      var key = host ? host.dataset.spaceKey : "";
      if (key) location.href = "/spaces/" + key + "/pages/new?parent=" + button.dataset.child;
    });
  });

  /*트리: 위/아래 정렬 (hidden form POST)*/
  document.querySelectorAll("[data-reorder]").forEach(function (button) {
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      var form = document.createElement("form");
      form.method = "post";
      form.action = "/pages/" + button.dataset.reorder + "/reorder";
      form.innerHTML =
        '<input type="hidden" name="csrf" value="' + CSRF_TOKEN + '">' +
        '<input type="hidden" name="direction" value="' + button.dataset.dir + '">';
      document.body.appendChild(form);
      form.submit();
    });
  });

  /*확인 다이얼로그 폼*/
  document.querySelectorAll("form[data-confirm]").forEach(function (form) {
    form.addEventListener("submit", function (event) {
      if (!window.confirm(form.dataset.confirm)) event.preventDefault();
    });
  });

  /*링크 복사*/
  document.querySelectorAll("[data-copy-url]").forEach(function (button) {
    button.addEventListener("click", function () {
      var label = button.dataset.copyLabel || "링크 복사";
      var done = function () {
        var old = button.textContent;
        button.textContent = "✓ 복사됨";
        setTimeout(function () { button.textContent = old || label; }, 1300);
      };
      if (navigator.clipboard) {
        navigator.clipboard.writeText(button.dataset.copyUrl).then(done, done);
      } else {
        done();
      }
    });
  });

  /*플래시 자동 페이드*/
  setTimeout(function () {
    document.querySelectorAll("[data-flash]").forEach(function (form) {
      form.classList.add("fade");
      setTimeout(function () { form.remove(); }, 600);
    });
  }, 4200);

  /*에디터 전: 숨긴 textarea 복원(tinymce 실패해도 저장 가능하게)*/
  window.addEventListener("pageshow", function () {
    var ta = document.getElementById("body");
    if (ta) ta.style.visibility = "hidden";
  });

  /* ── 행/페이지 메뉴 ────────────────────────────── */
  function sync_focus_buttons() {
    var is_active = document.body.classList.contains("focus");
    document.querySelectorAll("[data-focus]").forEach(function (button) {
      if (button.classList.contains("focus-exit")) button.textContent = is_active ? "✕ 나가기" : "✕";
      else button.textContent = is_active ? "🎯 포커스 종료" : "🎯 포커스";
    });
  }
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && document.body.classList.contains("focus")) {
      document.body.classList.remove("focus");
      sync_focus_buttons();
    }
  });

  function post_hidden_form(action, fields, confirm_text) {
    if (confirm_text && !window.confirm(confirm_text)) return;
    var form = document.createElement("form");
    form.method = "post";
    form.action = action;
    form.innerHTML =
      '<input type="hidden" name="csrf" value="' + CSRF_TOKEN + '">' +
      Object.keys(fields).map(function (field_key) {
        return '<input type="hidden" name="' + field_key + '" value="' + String(fields[field_key]).replace(/"/g, "&quot;") + '">';
      }).join("");
    document.body.appendChild(form);
    form.submit();
  }

  var move_parent_cache = null;
  function fill_move_parent_options(modal, page_id, space_key) {
    var space_select = modal.querySelector("[data-move-space]");
    var parent_select = modal.querySelector("[data-move-parent]");
    var build_options = function () {
      parent_select.innerHTML = '<option value="">— 트리 루트 —</option>';
      (move_parent_cache || []).forEach(function (space) {
        var space_group = document.createElement("optgroup");
        space_group.label = space.icon + " " + space.name;
        space.pages.forEach(function (child) {
          if (String(child.id) === String(page_id)) return;
          var option = document.createElement("option");
          option.value = child.id;
          option.textContent = "— ".repeat(child.depth) + child.title;
          space_group.appendChild(option);
        });
        parent_select.appendChild(space_group);
      });
    };
    fetch("/api/spaces-pages.json").then(function (row_rect) { return row_rect.json(); }).then(function (data) {
      move_parent_cache = data;
      if (space_key) {
        var hit = data.find(function (space_item) { return space_item.key === space_key; });
        if (hit) space_select.value = hit.id;
      }
      build_options();
    });
  }

  /* ── 포커스/사이드바 토글 ── */
  document.addEventListener("click", function (event) {
    if (event.target.closest("[data-side-toggle]")) {
      document.body.classList.toggle("side-collapsed");
    }
  });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "[" || event.metaKey || event.ctrlKey || event.altKey) return;
    var target_node = event.target;
    if (target_node && (target_node.tagName === "INPUT" || target_node.tagName === "TEXTAREA" || target_node.isContentEditable)) return;
    document.body.classList.toggle("side-collapsed");
  });

  document.addEventListener("click", function (event) {
    var focus_button = event.target.closest("[data-focus]");
    if (focus_button) {
      document.body.classList.toggle("focus");
      sync_focus_buttons();
      return;
    }
    var menu_button2 = event.target.closest("[data-menu-wrap-btn], .tree-btn.menu");
    if (menu_button2) {
      var menu_wrap = menu_button2.closest("[data-menu-wrap]");
      var was_open = menu_wrap.classList.contains("open");
      document.querySelectorAll("[data-menu-wrap].open").forEach(function (wrap) { wrap.classList.remove("open"); });
      if (!was_open) menu_wrap.classList.add("open");
      event.preventDefault();
      return;
    }
    if (!event.target.closest("[data-menu-wrap]")) {
      document.querySelectorAll("[data-menu-wrap].open").forEach(function (wrap) { wrap.classList.remove("open"); });
    }
    var close_button = event.target.closest("[data-modal-close]");
    if (close_button) { close_button.closest(".modal").hidden = true; return; }
    if (event.target.classList && event.target.classList.contains("modal")) event.target.hidden = true;

    var info_trigger = event.target.closest("[data-pageinfo]");
    if (info_trigger) {
      var info_modal = document.querySelector('.modal[data-modal="info"]');
      if (info_modal) info_modal.hidden = false;
      return;
    }
    var restrict_trigger = event.target.closest("[data-restrict]");
    if (restrict_trigger) {
      var restrict_modal = document.querySelector('.modal[data-modal="restrict"]');
      if (restrict_modal) restrict_modal.hidden = false;
      return;
    }
    var move_trigger = event.target.closest("[data-move]");
    if (move_trigger) {
      var move_modal = document.querySelector('.modal[data-modal="move"]');
      if (move_modal) {
        move_modal.hidden = false;
        fill_move_parent_options(move_modal, move_trigger.dataset.move, (move_trigger.closest("[data-space-key]") || {}).dataset && move_trigger.closest("[data-space-key]").dataset.spaceKey);
      }
      return;
    }
    var rename_trigger = event.target.closest("[data-rename]");
    if (rename_trigger) {
      var row = rename_trigger.closest(".tree-row");
      var rename_input = row && row.querySelector("input.rename");
      if (rename_input) {
        var link = row.querySelector("a.tree-title");
        if (link) link.hidden = true;
        rename_input.hidden = false;
        rename_input.focus();
        rename_input.select();
        var done = false;
        rename_input.onkeydown = function (event) {
          if (event.key === "Enter") { event.preventDefault(); done = true; post_hidden_form("/pages/" + rename_trigger.dataset.rename + "/rename", { title: rename_input.value }); }
          if (event.key === "Escape") { done = true; rename_input.hidden = true; if (link) link.hidden = false; }
        };
        rename_input.onblur = function () { if (!done) { done = true; post_hidden_form("/pages/" + rename_trigger.dataset.rename + "/rename", { title: rename_input.value }); } };
      }
      return;
    }
    var copy_trigger = event.target.closest("[data-copy]");
    if (copy_trigger) { post_hidden_form("/pages/" + copy_trigger.dataset.copy + "/copy", {}); return; }
    var delete_trigger = event.target.closest("[data-del]");
    if (delete_trigger) {
      post_hidden_form("/pages/" + delete_trigger.dataset.del + "/delete", {},
        "페이지와 하위 페이지·버전·코멘트·첨부를 다 지울까요?");
      return;
    }
    var notif_item = event.target.closest(".notif-item");
    if (notif_item) {
      try {
        var params = new URLSearchParams({ nid: notif_item.dataset.notif, csrf: CSRF_TOKEN });
        navigator.sendBeacon(
          "/notifications/read",
          new Blob([space.toString()], { type: "application/x-www-form-urlencoded" })
        );
      } catch (error) {}
      return;
    }
    var reply_button = event.target.closest("[data-reply-for]");
    if (reply_button) {
      var comment_node = reply_button.closest(".comment");
      var reply_form = comment_node && comment_node.querySelector(":scope > .comment-body > .reply-form");
      if (reply_form) {
        reply_form.hidden = !reply_form.hidden;
        if (!reply_form.hidden) reply_form.querySelector("textarea").focus();
      }
      return;
    }
    var jump_trigger = event.target.closest("[data-jump-mark]");
    if (jump_trigger) {
      var mark_span = document.querySelector('.inline-mark[data-mark="' + jump_trigger.dataset.jumpMark + '"], .inline-mark[data-mark="' + jump_trigger.getAttribute("data-jump-mark") + '"]');
      if (!mark_span) mark_span = document.querySelector('[data-mark="' + jump_trigger.dataset.jumpMark + '"]');
      if (mark_span) {
        mark_span.scrollIntoView({ block: "center", behavior: "smooth" });
        mark_span.classList.add("inline-mark-flash");
        setTimeout(function () { mark_span.classList.remove("inline-mark-flash"); }, 1500);
      }
      return;
    }
    var tree_trigger = event.target.closest("[data-tree]");
    if (tree_trigger) {
      var panel = tree_trigger.closest(".sidebar-tree");
      panel.querySelectorAll("details").forEach(function (details_node) { details_node.open = tree_trigger.dataset.tree === "open"; });
    }
  });

  /* ── 트리 필터 ─────────────────────────────────── */
  document.addEventListener("input", function (event) {
    var filter_input = event.target.closest && event.target.closest(".tree-filter");
    if (!filter_input) return;
    var panel = filter_input.closest(".sidebar-tree");
    var filter_query = filter_input.value.trim().toLowerCase();
    panel.querySelectorAll("li.tree-node").forEach(function (li) {
      var target_node = li.querySelector(".tree-title");
      var hit = !filter_query || (target_node && target_node.textContent.toLowerCase().indexOf(filter_query) >= 0);
      li.classList.toggle("hide", !!filter_query && !hit);
      if (filter_query) {
        var details_node = li.querySelector("details");
        if (details_node) details_node.open = !!filter_query;
      }
    });
  });

  /* ── 트리 드래그앤드롭 (이동/정렬) ───────────────── */
  var dragged_page_id = null;
  function clear_drop_zones() {
    document.querySelectorAll(".tree-row.drop-before, .tree-row.drop-after, .tree-row.drop-inside")
      .forEach(function (row_rect) { row_rect.classList.remove("drop-before", "drop-after", "drop-inside"); });
    document.querySelectorAll("li.tree-node.dragging").forEach(function (l) { l.classList.remove("dragging"); });
  }
  document.addEventListener("dragstart", function (event) {
    var li = event.target.closest("li.tree-node[draggable]");
    if (!li) return;
    dragged_page_id = li.dataset.page;
    li.classList.add("dragging");
    try {
      event.dataTransfer.setData("text/plain", dragged_page_id);
      event.dataTransfer.effectAllowed = "move";
    } catch (error) {}
  });
  document.addEventListener("dragend", clear_drop_zones);
  document.addEventListener("dragover", function (event) {
    var row = event.target.closest(".tree-row");
    if (!row || !dragged_page_id) return;
    if (row.dataset.row === dragged_page_id) return;
    event.preventDefault();
    try { event.dataTransfer.dropEffect = "move"; } catch (error) {}
    var row_rect = row.getBoundingClientRect();
    var offset_ratio = (event.clientY - row_rect.top) / row_rect.height;
    var drop_position = offset_ratio < 0.3 ? "before" : offset_ratio > 0.7 ? "after" : "inside";
    clear_drop_zones();
    row.classList.add("drop-" + drop_position);
  });
  document.addEventListener("drop", function (event) {
    var row = event.target.closest(".tree-row");
    if (!row || !dragged_page_id) return;
    event.preventDefault();
    var drop_position = row.classList.contains("drop-inside") ? "inside"
      : row.classList.contains("drop-after") ? "after" : "before";
    var sibling_id = row.dataset.row;
    clear_drop_zones();
    post_hidden_form("/pages/" + dragged_page_id + "/reorder-to", { sibling_id: sibling_id, pos: drop_position });
    dragged_page_id = null;
  });

  /* ── 위젯: 하위 페이지 목록 (뷰 + 에디터 iframe) ── */
  function fill_children_in(root) {
    root.querySelectorAll(".wiki-children").forEach(function (widget) {
      if (widget.dataset.filled) return;
      widget.dataset.filled = "1";
      var parent_page_id = widget.dataset.parent;
      if (!parent_page_id || parent_page_id === "0") {
        widget.innerHTML = "<span class=\"muted\">저장하면 하위 페이지가 목록으로 나와요.</span>";
        return;
      }
      fetch("/pages/" + parent_page_id + "/children.json", { credentials: "same-origin" })
        .then(function (row_rect) { return row_rect.ok ? row_rect.json() : []; })
        .then(function (rows) {
          if (!rows.length) { widget.innerHTML = "<span class=\"muted\">하위 페이지가 없어요.</span>"; return; }
          widget.innerHTML = "<b class=\"wc-title\">🌿 하위 페이지</b><ul>" + rows.map(function (child) {
            return "<li>" + child.icon + " <a href=\"/pages/" + child.id + "\">" + child.title + "</a></li>";
          }).join("") + "</ul>";
        })
        .catch(function () {});
    });
  }
  function fill_children() {
    fill_children_in(document);
    fill_widgets_in(document);
    fill_img_styles_in(document);
    fill_link_faces_in(document);
    var editor_frame = document.querySelector(".tox-edit-area__iframe");
    if (editor_frame && editor_frame.contentDocument) {
      fill_children_in(editor_frame.contentDocument);
      fill_widgets_in(editor_frame.contentDocument);
      fill_img_styles_in(editor_frame.contentDocument);
      fill_link_faces_in(editor_frame.contentDocument);
    }
  }
  /* ── 위젯: 라벨 목록(결정보고서) / 액션 항목 ── */
  function fill_widgets_in(root) {
    root.querySelectorAll(".wiki-widget[data-widget=labels]").forEach(function (widget) {
      if (widget.dataset.filled) return;
      widget.dataset.filled = "1";
      var state = { since: "", sort: widget.dataset.sort === "old" ? "old" : "updated" };
      function render() {
        widget.innerHTML = "";
        var title = document.createElement("b");
        title.className = "wl-title";
        title.textContent = "🏷 #" + widget.dataset.label;
        widget.appendChild(title);
        var chips = document.createElement("div");
        chips.className = "wl-chips";
        var periods = [["전체", ""], ["7일", "7"], ["30일", "30"]];
        periods.forEach(function (pair) {
          var chip = document.createElement("button");
          chip.type = "button";
          chip.className = "wl-chip" + ((state.since === pair[1]) ? " on" : "");
          chip.textContent = pair[0];
          chip.onmousedown = function (event) { event.preventDefault(); };
          chip.onclick = function () { state.since = pair[1]; render(); };
          chips.appendChild(chip);
        });
        var sort_chip = document.createElement("button");
        sort_chip.type = "button";
        sort_chip.className = "wl-chip" + (state.sort === "old" ? " on" : "");
        sort_chip.textContent = state.sort === "old" ? "오래된" : "최신";
        sort_chip.onmousedown = function (event) { event.preventDefault(); };
        sort_chip.onclick = function () { state.sort = state.sort === "old" ? "updated" : "old"; render(); };
        chips.appendChild(sort_chip);
        widget.appendChild(chips);
        var list = document.createElement("ul");
        list.className = "wl-rows";
        list.innerHTML = "<li class=\"muted\">불러오는 중…</li>";
        widget.appendChild(list);
        var since_iso = "";
        if (state.since) {
          var since_date = new Date(Date.now() - Number(state.since) * 86400000);
          since_iso = since_date.toISOString().slice(0, 10) + "T00:00:00";
        }
        fetch("/api/widgets/labels.json?label=" + encodeURIComponent(widget.dataset.label) +
          "&since=" + since_iso + "&sort=" + state.sort, { credentials: "same-origin" })
          .then(function (response) { return response.ok ? response.json() : []; })
          .then(function (rows) {
            if (!rows.length) { list.innerHTML = "<li class=\"muted\">라벨된 페이지가 없어요.</li>"; return; }
            list.innerHTML = rows.map(function (row) {
              return "<li><a href=\"/pages/" + row.id + "\">" + row.icon + " " + row.title + "</a>" +
                (row.summary ? " <span class=\"wl-sum\">" + row.summary + "</span>" : "") +
                "<br><span class=\"muted wl-meta\">" + row.actor + " · " + row.updated + "</span></li>";
            }).join("");
          })
          .catch(function () { list.innerHTML = "<li class=\"muted\">불러오기에 실패했어요.</li>"; });
      }
      render();
    });
    root.querySelectorAll(".wiki-actions").forEach(function (group) {
      if (group.dataset.filled) return;
      group.dataset.filled = "1";
      var group_page_id = group.dataset.page || "";
      if (!group_page_id || group_page_id === "0") {
        var host_group = group;
        while (host_group && (!host_group.dataset.page || host_group.dataset.page === "0")) {
          host_group = host_group.parentElement;
        }
        group_page_id = host_group ? host_group.dataset.page : "";
      }
      if (!group_page_id || group_page_id === "0") {
        group.querySelectorAll(".wiki-action").forEach(function (row) {
          if (row.dataset.done === "1") { row.classList.add("done"); row.querySelector(".wa-box").classList.add("on"); }
        });
        var note = document.createElement("span");
        note.className = "muted";
        note.textContent = " 저장하면 체크가 저장돼요.";
        group.appendChild(note);
        return;
      }
      fetch("/pages/" + group_page_id + "/actions.json", { credentials: "same-origin" })
        .then(function (response) { return response.ok ? response.json() : {}; })
        .then(function (state_map) {
          group.querySelectorAll(".wiki-action").forEach(function (row) {
            var stored = state_map[row.dataset.key];
            var is_done = stored ? stored.done : row.dataset.done === "1";
            row.classList.toggle("done", !!is_done);
            row.querySelector(".wa-box").classList.toggle("on", !!is_done);
            if (stored && stored.user) row.dataset.user = stored.user;
          });
        })
        .catch(function () {});
    });
  }
  document.addEventListener("click", function (event) {
    var box = event.target.closest(".wa-box");
    if (!box) return;
    var row = box.closest(".wiki-action");
    var group = row && row.closest(".wiki-actions");
    var page_id = group && group.dataset.page;
    if (!page_id || page_id === "0") {
      var host_group = group;
      while (host_group && (!host_group.dataset.page || host_group.dataset.page === "0")) {
        host_group = host_group.parentElement;
      }
      page_id = host_group ? host_group.dataset.page : "";
    }
    if (!page_id || page_id === "0") return;
    var done = !row.classList.contains("done");
    row.classList.toggle("done", done);
    box.classList.toggle("on", done);
    var token = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";
    var formdata = new FormData();
    formdata.append("csrf", token);
    formdata.append("page_id", page_id);
    formdata.append("key", row.dataset.key);
    formdata.append("done", done ? "1" : "0");
    fetch("/api/widgets/actions", { method: "POST", body: formdata, credentials: "same-origin" }).catch(function () {});
  });
  /* ── 본문 이미지 형식 — 폭%/정렬/캡션 (뷰+에디터) ── */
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
  function fill_img_styles_in(root) {
    var found = [];
    root.querySelectorAll("img").forEach(function (image) {
      var match = /\/attachments\/(\d+)\/raw/.exec(image.getAttribute("src") || "");
      if (match) found.push({ image: image, id: match[1] });
    });
    if (!found.length) return;
    var host = root.querySelector(".wiki-content[data-page]") || root.querySelector(".tox-editor-body[data-page]");
    var page_id = host ? host.dataset.page : "";
    if (!page_id || page_id === "0") return;
    fetch("/pages/" + page_id + "/img-styles.json", { credentials: "same-origin" })
      .then(function (response) { return response.ok ? response.json() : {}; })
      .then(function (style_map) {
        found.forEach(function (entry) {
          if (entry.image.dataset.styled) return;
          entry.image.dataset.styled = "1";
          apply_image_format(entry.image, style_map[entry.id]);
        });
      })
      .catch(function () {});
  }
  /* ── 링크 표시 — 카드/주소/글자 (뷰+에디터) ── */
  function render_link_face(anchor, style, card) {
    var href = anchor.getAttribute("href") || "";
    var label = anchor.dataset.label || href;
    anchor.classList.toggle("wiki-linkcard", style === "card" && !!card);
    if (style === "url") {
      anchor.textContent = href;
    } else if (style === "text") {
      anchor.textContent = label;
    } else {
      anchor.textContent = "";
      var icon = document.createElement("span");
      icon.className = "wl-card-ico";
      if (card && card.icon) {
        var icon_img = document.createElement("img");
        icon_img.src = card.icon;
        icon_img.className = "wl-card-img";
        icon.appendChild(icon_img);
      } else {
        icon.textContent = (card && card.icon_text) || "🔗";
      }
      var body = document.createElement("span");
      body.className = "wl-card-body";
      var title = document.createElement("b");
      title.textContent = card ? card.title : label;
      var desc = document.createElement("span");
      desc.className = "wl-card-desc";
      desc.textContent = card ? card.desc : "";
      var host = document.createElement("span");
      host.className = "wl-card-host";
      host.textContent = card ? card.host : "";
      body.appendChild(title);
      body.appendChild(desc);
      body.appendChild(host);
      anchor.appendChild(icon);
      anchor.appendChild(body);
    }
    anchor.dataset.style = style;
  }
  function fetch_link_card(href) {
    return fetch("/api/widgets/link-card.json?url=" + encodeURIComponent(href), { credentials: "same-origin" })
      .then(function (response) { return response.ok ? response.json() : null; })
      .catch(function () { return null; });
  }
  function fill_link_faces_in(root) {
    var anchors = root.querySelectorAll("a.wiki-link");
    if (!anchors.length) return;
    var host_node = root.querySelector(".wiki-content[data-page]") || root.querySelector(".tox-editor-body[data-page]");
    var page_id = host_node ? host_node.dataset.page : "";
    if (!page_id || page_id === "0") return;
    fetch("/pages/" + page_id + "/link-styles.json", { credentials: "same-origin" })
      .then(function (response) { return response.ok ? response.json() : {}; })
      .then(function (style_map) {
        var hrefs = [];
        anchors.forEach(function (anchor) {
          var href = anchor.getAttribute("href") || "";
          if (hrefs.indexOf(href) < 0) hrefs.push(href);
        });
        Promise.all(hrefs.map(fetch_link_card)).then(function (cards) {
          var card_map = {};
          hrefs.forEach(function (href, index) { card_map[href] = cards[index]; });
          anchors.forEach(function (anchor) {
            var href = anchor.getAttribute("href") || "";
            var style = style_map[href] || anchor.dataset.style || "card";
            render_link_face(anchor, style, card_map[href]);
          });
        });
      })
      .catch(function () {});
  }
  var link_bar = null;
  function close_link_bar() { if (link_bar) { link_bar.remove(); link_bar = null; } }
  document.addEventListener("mousedown", function (event) {
    if (link_bar && !link_bar.contains(event.target)) close_link_bar();
  });
  document.addEventListener("click", function (event) {
    var anchor = event.target.closest && event.target.closest("a.wiki-link");
    if (!anchor) return;
    event.preventDefault();
    close_link_bar();
    var rect = anchor.getBoundingClientRect();
    link_bar = document.createElement("div");
    link_bar.className = "linkbar";
    link_bar.style.position = "fixed";
    link_bar.style.left = Math.max(4, rect.x) + "px";
    link_bar.style.top = (rect.bottom + 4) + "px";
    var href = anchor.getAttribute("href") || "";
    [["카드", "card"], ["주소", "url"], ["글자", "text"]].forEach(function (pair) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "wl-chip";
      chip.textContent = pair[0];
      chip.onmousedown = function (mouse_event) { mouse_event.preventDefault(); };
      chip.onclick = function () {
        var token = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";
        var formdata = new FormData();
        formdata.append("csrf", token);
        formdata.append("href", href);
        formdata.append("style", pair[1]);
        fetch("/pages/" + (anchor.closest("[data-page]") || document.body).dataset.page + "/link-style",
          { method: "POST", body: formdata, credentials: "same-origin" })
          .then(function () {
            return pair[1] === "card" ? fetch_link_card(href) : null;
          })
          .then(function (card) { render_link_face(anchor, pair[1], card); })
          .catch(function () {});
        close_link_bar();
      };
      link_bar.appendChild(chip);
    });
    var open_chip = document.createElement("button");
    open_chip.type = "button";
    open_chip.className = "wl-chip";
    open_chip.textContent = "↗ 열기";
    open_chip.onmousedown = function (mouse_event) { mouse_event.preventDefault(); };
    open_chip.onclick = function () { window.location.href = href; };
    link_bar.appendChild(open_chip);
    document.body.appendChild(link_bar);
  });
  /* ── 작성 폭 — 좁게/넓게/최대 순환 (뷰+에디터 버튼) ── */
  var WIDTH_STATES = ["narrow", "wide", "max"];
  var WIDTH_LABELS = { narrow: "폭·좁게", wide: "폭·넓게", max: "폭·최대" };
  function current_width_state() {
    for (var index = 0; index < WIDTH_STATES.length; index++) {
      if (document.body.classList.contains("pw-" + WIDTH_STATES[index])) return WIDTH_STATES[index];
    }
    return "narrow";
  }
  function sync_width_buttons() {
    var state = current_width_state();
    var next_label = WIDTH_LABELS[WIDTH_STATES[(WIDTH_STATES.indexOf(state) + 1) % WIDTH_STATES.length]];
    document.querySelectorAll("[data-width-toggle]").forEach(function (button) {
      button.textContent = WIDTH_LABELS[state];
      button.title = "작성 폭 — 다음: " + next_label;
    });
  }
  document.addEventListener("click", function (event) {
    var toggle = event.target.closest("[data-width-toggle]");
    if (!toggle) return;
    var state = current_width_state();
    var next = WIDTH_STATES[(WIDTH_STATES.indexOf(state) + 1) % WIDTH_STATES.length];
    document.body.classList.remove("pw-" + state);
    document.body.classList.add("pw-" + next);
    try { localStorage.setItem("wiki-width", next); } catch (storage_error) {}
    sync_width_buttons();
  });
  sync_width_buttons();
  /* ── 전체 펼침/접기 ── */
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-expand]");
    if (!button) return;
    window.__expand_count = (window.__expand_count || 0) + 1;
    var open = button.dataset.expand === "open";
    document.querySelectorAll("details").forEach(function (details_node) { details_node.open = open; });
    var editor_frame = document.querySelector(".tox-edit-area__iframe");
    if (editor_frame && editor_frame.contentDocument) {
      editor_frame.contentDocument.querySelectorAll("details").forEach(function (details_node) { details_node.open = open; });
    }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fill_children);
  else fill_children();
  var editor_poll_timer = setInterval(function () {
    if (window.tinymce && tinymce.get && tinymce.get("body")) { fill_children(); }
  }, 900);
  setTimeout(function () { clearInterval(editor_poll_timer); }, 15000);
})();
