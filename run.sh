#!/usr/bin/env bash
# 컨플루언스 스타일 위키 — 기동/정지/리셋 (Linux/macOS)
#   ./run.sh          기동 (TinyMCE 없으면 자동 벤더링 → compose up → healthz 대기)
#   ./run.sh --logs   웹 로그 따라가기
#   ./run.sh --down   정지 + 컨테이너 제거
#   ./run.sh --reset  정지 + DB 볼륨/업로드 삭제 (시드 재실행)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

WEB="http://127.0.0.1:9088"
MODE="${1:-up}"

case "$MODE" in
  --logs)
    exec docker compose logs -f web
    ;;
  --down)
    docker compose down
    echo "정지됨."
    ;;
  --reset)
    docker compose down
    if docker volume rm confluence-toy_pgdata 2>/dev/null; then
      echo "볼륨 confluence-toy_pgdata 삭제됨"
    else
      echo "볼륨 confluence-toy_pgdata 없음 (신규 기동 시 재생성)"
    fi
    rm -rf data/uploads/*
    echo "업로드 비움 — 다음 기동에서 시드가 재실행된다."
    ;;
  *)
    if [ -f app/static/tinymce/langs/ko_KR.js ]; then
      echo "[1/3] TinyMCE 있음 — 건너뜀"
    else
      echo "[1/3] TinyMCE 벤더링..."
      bash tools/fetch-tinymce.sh
    fi
    echo "[2/3] compose up..."
    docker compose up -d --build
    echo "[3/3] healthz 대기..."
    for _ in $(seq 1 30); do
      if curl -sf -m 4 "$WEB/healthz" >/dev/null; then
        echo "준비 완료 — $WEB"
        echo "  계정: admin/admin123 · editor/editor123 · viewer/viewer123"
        exit 0
      fi
      sleep 2
    done
    echo "healthz 타임아웃 — ./run.sh --logs 로 확인" >&2
    exit 1
    ;;
esac
