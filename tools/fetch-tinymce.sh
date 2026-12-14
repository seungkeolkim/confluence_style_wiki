#!/usr/bin/env bash
# TinyMCE 6.8.6 + 한국어 팩을 호스트(app/static/tinymce)로 내려받기.
# 마운트 방식이라 이미지에 구우지 않는다 — 최초 1회(또는 --force) 실행.
#   bash tools/fetch-tinymce.sh [--force]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="$ROOT/app/static/tinymce"
TMP="$ROOT/data/tmp/tinymce-fetch"
KR_URL="https://registry.npmjs.org/tinymce-langs/-/tinymce-langs-1.0.0.tgz"

mkdir -p "$TMP" "$DEST"

FORCE=0
[ "${1:-}" = "--force" ] && FORCE=1

NEED_KR=0
NEED_MAIN=0
[ -f "$DEST/langs/ko_KR.js" ] || NEED_KR=1
[ -f "$DEST/tinymce.min.js" ] || NEED_MAIN=1

if [ $NEED_MAIN = 1 ]; then
  V6=$(curl -sL "https://unpkg.com/tinymce@6/package.json" \
    | grep -o '"version":"[^"]*"' | head -1 | cut -d'"' -f4)
  [ -n "$V6" ] || { echo "tinymce@6 버전 조회 실패" >&2; exit 1; }
  echo "tinymce $V6 내려받는 중..."
  curl -sL -o "$TMP/tinymce6.tgz" "https://registry.npmjs.org/tinymce/-/tinymce-$V6.tgz" \
    || { echo "tarball 다운로드 실패" >&2; exit 1; }
  # package/ 루트 평탄화 전개
  FLAT="$TMP/flat"
  rm -rf "$FLAT"; mkdir -p "$FLAT"
  tar -xzf "$TMP/tinymce6.tgz" -C "$FLAT" --strip-components 1
  [ -f "$FLAT/tinymce.min.js" ] || { echo "tinymce 전개 실패" >&2; exit 1; }
  if [ $FORCE = 1 ]; then rm -rf "$DEST"; fi
  mkdir -p "$DEST"
  cp -R "$FLAT"/. "$DEST"/
  echo "tinymce 전개 완료: $DEST"
fi

if [ $NEED_KR = 1 ]; then
  echo "한국어 팩(ko_KR) 내려받는 중..."
  curl -sL -o "$TMP/langs.tgz" "$KR_URL" || { echo "언어팩 다운로드 실패" >&2; exit 1; }
  LTMP="$TMP/langsextract"
  rm -rf "$LTMP"; mkdir -p "$LTMP"
  tar -xzf "$TMP/langs.tgz" -C "$LTMP" package/langs/ko_KR.js
  [ -f "$LTMP/package/langs/ko_KR.js" ] || { echo "ko_KR.js 전개 실패" >&2; exit 1; }
  mkdir -p "$DEST/langs"
  cp "$LTMP/package/langs/ko_KR.js" "$DEST/langs/ko_KR.js"
  echo "ko_KR.js 완료"
fi

# 검증
BAD=()
for C in tinymce.min.js plugins/table/plugin.min.js plugins/image/plugin.min.js \
         plugins/codesample/plugin.min.js plugins/quickbars/plugin.min.js \
         themes/silver/theme.min.js langs/ko_KR.js; do
  [ -f "$DEST/$C" ] || BAD+=("$C")
done
if [ ${#BAD[@]} -gt 0 ]; then
  echo "누락: ${BAD[*]}" >&2
  exit 1
fi
SIZE=$(du -sm "$DEST" | cut -f1)
echo "OK — tinymce ${SIZE}MB, 7개 검증 통과"
