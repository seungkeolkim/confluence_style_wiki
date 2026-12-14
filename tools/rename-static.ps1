# 2) 템플릿/CSS/JS: 클래스·변수·상수 케이스 정리
$files = Get-ChildItem app\templates\*.html, app\templates\partials\*.html, app\static\css\*.css, app\static\js\*.js
$pairs = @(
  @("anchor_sel", "anchor_selected"), @("anchor_pre", "anchor_before"), @("anchor_post", "anchor_after"),
  @("img-handles", "resize-overlay"),
  @("imgh-chip", "resize-chip"),
  @("imgh-", "resize-handle-"),
  @("imgh", "resize-handle"),
  @('"tbar"', '"table-bar"'), @(".tbar", ".table-bar"), @("tbar.", "tableBar."),
  @(" tbar ", " tableBar "), @("(tbar", "(tableBar"),
  @("nb-badge", "notif-badge"), @("nb-pop", "notif-pop"), @("nb-head", "notif-head"),
  @("nb-item", "notif-item"), @("nb-text", "notif-text"), @("nb-time", "notif-time"),
  @("nb-empty", "notif-empty"),
  @("bell", "notif-bell"),
  @("icbubble", "inline-bubble"), @("icpop", "inline-pop"), @("ic-quote", "inline-quote"),
  @("ic-ops", "inline-ops"), @("ic-row", "inline-row"),
  @("ic-flash", "inline-mark-flash"), @("icflash", "inline-mark-flash"),
  @("ic-done", "inline-mark-done"),
  @(".ic,", ".inline-mark,"), @(".ic {", ".inline-mark {"), @("span.ic ", "span.inline-mark "),
  @(".ic[", ".inline-mark["),
  @('"ic"', '"inline-mark"'), @("'ic'", "'inline-mark'"), @('class="ic', 'class="inline-mark'),
  @("data-jump-ic", "data-jump-mark"), @("jumpIc", "jumpMark"), @("data-ic", "data-mark"),
  @("rowmenu-pop", "menu-pop"), @("rowmenu", "menu-wrap"),
  @("usermenu-pop", "user-menu-pop"), @("usermenu", "user-menu"), @("userchip", "user-chip"),
  @("pt-row", "tree-row"), @("pt-title", "tree-title"), @("pt-btn", "tree-btn"),
  @("pt-caret", "tree-caret"), @("ptree", "page-tree"), @("tli", "tree-node"),
  @("tree-panel", "sidebar-tree"),
  @("tb-switch-ico", "switcher-ico"), @("tb-switch", "space-switcher"),
  @("tb-btn", "topbar-btn"), @("tb-link", "topbar-link"), @("tb-create", "topbar-create"),
  @("ssh-ico", "space-menu-ico"), @("ssh", "space-menu-btn"), @("side-space-head", "space-menu"),
  @("side-sec-link", "side-section-link"), @("side-sec-add", "side-section-add"),
  @("side-sec", "side-section"),
  @("vsum", "version-summary"), @("ver-restore", "version-restore"),
  @("chk-row", "check-row"), @("chk-grid", "check-grid"), @("chk-head", "check-head"),
  @("chk", "check"),
  @("side-logo", "side-brand"),
  @("{% set sc =", "{% set nav ="), @("sc.", "nav."),
  @("{% set nb =", "{% set notif ="), @("nb.", "notif."),
  @("{% set u =", "{% set me ="), @("u.", "me."),
  @("rv_set", "role_view_set"), @("re_set", "role_edit_set"),
  @("uv_set", "user_view_set"), @("ue_set", "user_edit_set"),
  @("TABLE3", "BLANK_TABLE"), @("activeI", "activeIndex"), @("scTimer", "bubbleTimer"),
  @("hWrap", "handleWrap"), @("showBar", "showTableBar"), @("killBar", "removeTableBar"),
  @("drawHandles", "drawResizeHandles"), @("killHandles", "removeResizeHandles"),
  @("selImg", "selectedImage"), @("selCells", "selectedCells"),
  @("USERS", "MEMBER_USERS"),
  @("X-CSRF_TOKEN", "X-CSRF-TOKEN-FIX"), @("CSRF", "CSRF_TOKEN"),
  @("X-CSRF-TOKEN-FIX", "X-CSRF-Token"),
  @("syncFocusLabel", "syncFocusBtns")
)
foreach ($f in $files) {
  $c = [IO.File]::ReadAllText($f.FullName)
  foreach ($p in $pairs) { $c = $c.Replace($p[0], $p[1]) }
  [IO.File]::WriteAllText($f.FullName, $c, (New-Object System.Text.UTF8Encoding $false))
}
"static done: " + ($files.Count)
