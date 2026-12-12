# The API and the worker: one image, two commands (see deploy/docker-compose.prod.yml).
# Build from api/: docker build -t purrfolio-api .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PATH=/app/.venv/bin:$PATH

# ffmpeg for videos (worker). The same uid as tusd's, so both can use the upload folder.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 1000 --no-create-home --shell /usr/sbin/nologin purrfolio

COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /usr/local/bin/uv

WORKDIR /app
# Dependencies first, so a code change doesn't reinstall them.
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project
COPY alembic.ini ./
COPY migrations ./migrations
COPY src ./src
RUN uv sync --locked --no-dev --no-editable

USER purrfolio
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
# Migrations run on every start; they are quick when there is nothing to do.
# Only Caddy reaches the API, so its X-Forwarded-* headers are trusted.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn --factory purrfolio.main:create_app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'"]
