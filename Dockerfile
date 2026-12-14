FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# 런타임 의존성만 이미지에 구움 — 소스/정상은 compose가 마운트.
# requirements 바뀔 때만: docker compose build web
COPY requirements.txt .
RUN pip install -r requirements.txt

ENV UPLOAD_DIR=/app/data/uploads \
    PORT=9088

EXPOSE 9088

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:' + __import__('os').environ.get('PORT', '9088') + '/healthz', timeout=4)"

# --reload: 마운트된 앱 코드/템플릿 변경이 자동 반영 (requirements 변경 시만 재빌드)
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --reload --reload-dir /app/app"]
