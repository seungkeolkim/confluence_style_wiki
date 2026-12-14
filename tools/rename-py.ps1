# 1) 파이썬: 모듈/클래스/테이블/컬럼/컨스트레인/변수 케이스 정리
$files = Get-ChildItem app\*.py, app\routers\*.py
$pairs = @(
  @(".deps", ".dependencies"),
  @(".textutil", ".text_utils"),
  @(".notify", ".notifiers"),
  @("Notif", "Notification"),
  @("page_watchers", "page_watches"),
  @("space_watchers", "space_watches"),
  @("uq_pw", "uq_page_watch"),
  @("uq_sw", "uq_space_watch"),
  @("uq_space_user", "uq_space_member"),
  @("anchor_pre", "anchor_before"),
  @("anchor_post", "anchor_after"),
  @("anchor_sel", "anchor_selected"),
  @("stored_name", "storage_name"),
  @("pa_rows", "access_rows"),
  @('class="ic{done}"', 'class="inline-mark{done}"'),
  @('" ic-done"', '" inline-mark-done"'),
  @("data-ic", "data-mark")
)
foreach ($f in $files) {
  $c = [IO.File]::ReadAllText($f.FullName)
  foreach ($p in $pairs) { $c = $c.Replace($p[0], $p[1]) }
  [IO.File]::WriteAllText($f.FullName, $c, (New-Object System.Text.UTF8Encoding $false))
}
Move-Item app\deps.py app\dependencies.py -Force
Move-Item app\textutil.py app\text_utils.py -Force
Move-Item app\notify.py app\notifiers.py -Force
"py done: " + ($files.Count)
