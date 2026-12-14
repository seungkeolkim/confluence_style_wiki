/* ── 위키 공통 JS — 메뉴/트리/정렬/확인/복사/플래시 ── */
(function () {
  "use strict";
  var CSRF = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";

  /*유저 메뉴 토글*/
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-usermenu-btn]");
    if (btn) {
      btn.parentElement.classList.toggle("open");
      return;
    }
    if (!e.target.closest("[data-usermenu]")) {
      document.querySelectorAll("[data-usermenu].open").forEach(function (m) {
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
        '<input type="hidden" name="csrf" value="' + CSRF + '">' +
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
})();
