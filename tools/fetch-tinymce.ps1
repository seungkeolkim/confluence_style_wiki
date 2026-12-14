# TinyMCE 6.8.6 + 한국어 팩을 호스트(app/static/tinymce)로 내려받기.
# 마운트 방식이라 이미지에 구우지 않는다 — 최초 1회(또는 -Force) 실행.
#   powershell -ExecutionPolicy Bypass -File tools\fetch-tinymce.ps1 [-Force]
param([switch]$Force)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path $root "app\static\tinymce"
$tmp = Join-Path $root "data\tmp\tinymce-fetch"
$krUrl = "https://registry.npmjs.org/tinymce-langs/-/tinymce-langs-1.0.0.tgz"

New-Item -ItemType Directory -Force -Path $tmp, $dest | Out-Null

$needKr = -not (Test-Path (Join-Path $dest "langs\ko_KR.js"))
$needMain = -not (Test-Path (Join-Path $dest "tinymce.min.js"))

if (($needMain -or $needKr) -or $Force) {
  if ($needMain -or $Force) {
    $v6 = (curl.exe -sL "https://unpkg.com/tinymce@6/package.json" | ConvertFrom-Json).version
    if (-not $v6) { throw "tinymce@6 버전 조회 실패" }
    Write-Host "tinymce $v6 내려받는 중..."
    $tgz = Join-Path $tmp "tinymce6.tgz"
    curl.exe -sL -o $tgz "https://registry.npmjs.org/tinymce/-/tinymce-$v6.tgz"
    if ($LASTEXITCODE) { throw "tarball 다운로드 실패" }
    # package/ 루트 평탄화 전개
    $flat = Join-Path $tmp "flat"
    New-Item -ItemType Directory -Force -Path $flat | Out-Null
    tar -xzf $tgz -C $flat --strip-components 1
    if (-not (Test-Path (Join-Path $flat "tinymce.min.js"))) { throw "tinymce 전개 실패" }
    if ($Force -and (Test-Path $dest)) { Remove-Item $dest -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item (Join-Path $flat "*") $dest -Recurse -Force
    Write-Host "tinymce 전개 완료: $dest"
  }
  if ($needKr -or $Force) {
    Write-Host "한국어 팩(ko_KR) 내려받는 중..."
    $ltgz = Join-Path $tmp "langs.tgz"
    curl.exe -sL -o $ltgz $krUrl
    if ($LASTEXITCODE) { throw "언어팩 다운로드 실패" }
    $ltmp = Join-Path $tmp "langsextract"
    New-Item -ItemType Directory -Force -Path $ltmp | Out-Null
    tar -xzf $ltgz -C $ltmp package/langs/ko_KR.js
    if (-not (Test-Path (Join-Path $ltmp "package\langs\ko_KR.js"))) { throw "ko_KR.js 전개 실패" }
    New-Item -ItemType Directory -Force -Path (Join-Path $dest "langs") | Out-Null
    Copy-Item (Join-Path $ltmp "package\langs\ko_KR.js") (Join-Path $dest "langs\ko_KR.js") -Force
    Write-Host "ko_KR.js 완료"
  }
} else {
  Write-Host "이미 존재 — 건너뜀 (강제: -Force)"
}

# 검증
$checks = @(
  "tinymce.min.js",
  "plugins\table\plugin.min.js",
  "plugins\image\plugin.min.js",
  "plugins\codesample\plugin.min.js",
  "plugins\quickbars\plugin.min.js",
  "themes\silver\theme.min.js",
  "langs\ko_KR.js"
)
$bad = @()
foreach ($c in $checks) {
  $p = Join-Path $dest $c
  if (-not (Test-Path $p)) { $bad += $c }
}
if ($bad.Count) { throw "누락: $($bad -join ', ')" }
$size = [math]::Round((Get-ChildItem $dest -Recurse | Measure-Object Length -Sum).Sum / 1MB, 1)
Write-Host "OK — tinymce ${size}MB, $($checks.Count)개 검증 통과"
