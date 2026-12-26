FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake libgl1 libglib2.0-0 libgomp1 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt

COPY backend/ .
RUN useradd -m appuser && mkdir -p /srv/db/snapshots /srv/db/raw /srv/models && chown -R appuser /srv
USER appuser

EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.api.main:get_app --factory --host 0.0.0.0 --port ${PORT:-8000}"]
