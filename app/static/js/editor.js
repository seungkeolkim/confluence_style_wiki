/* ── TinyMCE 초기화 — 컨플루언스 에디터 느낌 ──
   페이지 편집기(#body)에서만 로드 (page_edit.html 의 scripts 블록) */
(function () {
  "use strict";
  var form = document.getElementById("editor-form");
  if (!form || !window.tinymce) return;

  var PAGE_ID = form.dataset.pageId;
  var CSRF = (document.querySelector('meta[name="csrf-token"]') || {}).content || "";
  var ta = document.getElementById("body");
  if (ta) ta.style.visibility = "visible"; /* CSS 히든 해제 — tinymce 실패해도 원시 textarea로 저장 가능 */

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
    {
      title: "회의록",
      description: "안건·논의·결정 양식",
      content:
        "<h2>회의록</h2><p><strong>일시</strong>: <br><strong>참석</strong>: </p>" +
        "<h3>안건</h3><ol><li>안건 1</li></ol>" +
        "<h3>논의</h3><p></p>" +
        "<h3>결정사항</h3><ul><li>결정 1</li></ul>",
    },
    {
      title: "주간 보고",
      description: "이번 주/다음 주/이슈",
      content:
        "<h2>이번 주</h2><ul><li></li></ul>" +
        "<h2>다음 주</h2><ul><li></li></ul>" +
        "<h2>이슈·조언</h2><p></p>",
    },
    {
      title: "빈 표 (3×3)",
      description: "헤더 행 포함",
      content:
        "<table><thead><tr><th>열1</th><th>열2</th><th>열3</th></tr></thead>" +
        "<tbody><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>" +
        "<tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table>",
    },
  ];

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
    /* 6.8.6: textcolor/paste/textpattern/lineheight 는 코어 내장 — 플러그인 목록에서 뺀다 */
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
    block_formats:
      "본문=p; 제목 1=h1; 제목 2=h2; 제목 3=h3; 제목 4=h4; 제목 5=h5",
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
    entity_encoding: "raw",
    color_map: COLOR_MAP,
    color_cols: 10,
    codesample_languages: [
      { text: "XML/HTML", value: "xml" },
      { text: "CSS", value: "css" },
      { text: "JavaScript", value: "javascript" },
      { text: "Python", value: "python" },
      { text: "SQL", value: "sql" },
      { text: "JSON", value: "json" },
      { text: "Bash", value: "bash" },
    ],
    templates: TEMPLATES,
    template_cdate_classes: "cdate",
    table_appearance_options: true,
    quickbars_image_toolbar: "altcomment imagecaption | alignleft aligncenter alignright",
    quickbars_insert_toolbar: "quickimage quicktable | bold italic | alignleft aligncenter alignright | bullist numlist | blockquote | link",
    link_default_target: "",
    file_picker_types: "image media",
    /* 업로드 — 서버 /api/attachments/upload (XHR 이라 진행률 표시 가능) */
    images_upload_handler: function (blobInfo, progress) {
      return new Promise(function (resolve, reject) {
        var fd = new FormData();
        fd.append("file", blobInfo.blob(), blobInfo.filename());
        fd.append("page_id", PAGE_ID);
        fd.append("csrf", CSRF);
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
        xhr.setRequestHeader("X-CSRF-Token", CSRF);
        xhr.send(fd);
      });
    },
    setup: function (ed) {
      /* 초기화 끝나면 원시 textarea 다시 숨김 */
      ed.on("Init", function () { ta.style.visibility = "hidden"; });
      /* 저장 직전 최종 내용 반영 (Submit은 대문자 이벤트) */
      ed.on("Submit", function () { ed.save(); });
      ed.on("submit", function () { ed.save(); });
      ed.on("Change", function () {
        var dirty = ed.getContent() !== (ta.value || "");
        document.title = (dirty ? "● " : "") + document.title.replace(/^● /, "");
      });
    },
  });
})();
