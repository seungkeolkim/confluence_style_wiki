FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app/ app/

# TinyMCE 벤더링: npm 레지스트리에서 tarball 받아 static/tinymce 로 전개
# (컨테이너 빌드 시점에만 네트워크 사용, 런타임은 완전 로컬)
RUN python - <<'PY'
import io, json, os, tarfile, urllib.request

meta = json.load(urllib.request.urlopen("https://registry.npmjs.org/tinymce/latest", timeout=60))
url = meta["dist"]["tarball"]
print("downloading", url)
data = urllib.request.urlopen(url, timeout=180).read()
dest = "/app/app/static/tinymce"
os.makedirs(dest, exist_ok=True)
n = 0
with tarfile.open(fileobj=io.BytesIO(data)) as tf:
    for m in tf.getmembers():
        # npm tarball 루트: "package/..." — tinymce 패키지는
        # package/tinymce.min.js, package/plugins/... 형태 (중첩 tinymce/ 폴더 없음)
        if not m.name.startswith("package/") or m.name == "package/":
            continue
        rel = m.name[len("package/"):]
        target = os.path.join(dest, rel)
        if m.isdir():
            os.makedirs(target, exist_ok=True)
        else:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            f = tf.extractfile(m)
            with open(target, "wb") as out:
                out.write(f.read())
            n += 1
print("tinymce files:", n)
assert n > 50, "tinymce 전개 실패"
PY

ENV UPLOAD_DIR=/app/data/uploads \
    WIKI_PORT=9088

EXPOSE 9088

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:9088/healthz', timeout=4)"

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${WIKI_PORT}"]
