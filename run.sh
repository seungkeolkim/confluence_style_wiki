#!/usr/bin/env bash
# 컨플루언스 스타일 위키 — 기동/정지/리셋 (Linux/macOS)
#   ./run.sh          기동 (compose up → healthz 대기)
#   ./run.sh --logs   웹 로그 따라가기
#   ./run.sh --down   정지 + 컨테이너 제거
#   ./run.sh --reset  정지 + DB 볼륨/업로드/임시 삭제 (시드 재실행)
#
# compose 구현 감지: `docker compose`(플러그인) → 없으면 `docker-compose`(독립).
#   둘 다 없으면 설치 안내 후 종료 — `docker compose up -d`가
#   "unknown shorthand flag: 'd' in -d"로 뀌는 환경(플러그인 부재) 방어.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

WEB="http://127.0.0.1:9088"
MODE="${1:-up}"

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
  elif command -v docker-compose >/dev/null 2>&1; then
    docker-compose "$@"
  else
    cat >&2 <<'GUIDE'
compose 미발견 — 둘 중 하나로 설치해요.
  · Docker Desktop (mac/windows): 앱 설치만 해도 `docker compose` 동작
  · Linux/colima: 플러그인 설치
      brew install docker-compose            # mac
      sudo mkdir -p ~/.docker/cli-plugins
      ln -sfn "$(brew --prefix)/opt/docker-compose/bin/docker-compose" \
        ~/.docker/cli-plugins/docker-compose
    또는 배포판 패키지 (docker-compose-plugin / docker-compose)
GUIDE
    exit 1
  fi
}

case "$MODE" in
  --logs)
    exec compose logs -f web
    ;;
  --down)
    compose down
    echo "정지됨."
    ;;
  --reset)
    compose down
    if docker volume rm confluence-toy_pgdata 2>/dev/null; then
      echo "볼륨 confluence-toy_pgdata 삭제됨"
    else
      echo "볼륨 confluence-toy_pgdata 없음 (신규 기동 시 재생성)"
    fi
    rm -rf data/uploads/* data/tmp/*
    echo "업로드/임시 비움 — 다음 기동에서 시드(가이드·샘플 스페이스 포함)가 재실행된다."
    ;;
  *)
    echo "[1/2] compose up..."
    compose up -d --build
    echo "[2/2] healthz 대기..."
    for _ in $(seq 1 30); do
      if curl -sf -m 4 "$WEB/healthz" >/dev/null; then
        echo "준비 완료 — $WEB"
        echo "  계정: admin/admin123 · editor/editor123 · viewer/viewer123"
        echo "  샘플: /spaces/GUIDE · /spaces/SAMPLE (모든 계정 가시)"
        exit 0
      fi
      sleep 2
    done
    echo "healthz 타임아웃 — ./run.sh --logs 로 확인" >&2
    exit 1
    ;;
esac
