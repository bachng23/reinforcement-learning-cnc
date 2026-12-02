FROM python:3.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.10.11 /uv /bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock /app/sc_matchppo_runtime/
RUN uv sync --project /app/sc_matchppo_runtime --frozen --no-dev
RUN mkdir -p /var/lib/sc-matchppo && chown 10001:10001 /var/lib/sc-matchppo
COPY __init__.py api.py engine.py schemas.py store.py /app/sc_matchppo_runtime/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
USER 10001:10001
CMD ["/app/sc_matchppo_runtime/.venv/bin/uvicorn", "sc_matchppo_runtime.api:app", "--host", "0.0.0.0", "--port", "8000", "--limit-concurrency", "8"]
