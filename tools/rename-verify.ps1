# 3) 검증 스크립트 셀렉터
$f = Get-Item verify.mjs
$c = [IO.File]::ReadAllText($f.FullName)
$pairs = @(
  @("tree-panel", "sidebar-tree"),
  @("tb-switch", "space-switcher"), @("tb-create", "topbar-create"),
  @(".ssh", ".space-menu-btn"),
  @("li.tli.cur", ".tree-node.cur"), @("tli", "tree-node"),
  @("imgh-se", "resize-handle-se"), @("img-handles", "resize-overlay"),
  @("tbar", "table-bar"),
  @("nb-badge", "notif-badge"), @("nb-pop", "notif-pop"), @("nb-head", "notif-head"),
  @("bell", "notif-bell"),
  @("data-ic", "data-mark"),
  @("pt-row", "tree-row"), @("ptree", "page-tree"),
  @("rowmenu", "menu-wrap"),
  @("ver-restore", "version-restore"),
  @("vsum", "version-summary")
)
foreach ($p in $pairs) { $c = $c.Replace($p[0], $p[1]) }
[IO.File]::WriteAllText($f.FullName, $c, (New-Object System.Text.UTF8Encoding $false))
"verify done"
