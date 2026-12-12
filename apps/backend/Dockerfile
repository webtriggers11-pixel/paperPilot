FROM python:3.13-slim AS dependencies
WORKDIR /srv
RUN python -m venv /venv
COPY requirements.txt .
RUN /venv/bin/pip install --no-cache-dir --require-hashes -r requirements.txt

# What every backend service runs on, without our code.
FROM python:3.13-slim AS runtime
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /srv
RUN useradd --system --no-create-home --uid 10001 paperpilot
# A new volume mounted here takes over this owner.
RUN install -d -o paperpilot /data/invoices
COPY --from=dependencies /venv /venv
EXPOSE 8000
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]

# The intake worker only: OCR of scanned pages (ADR-0026). The ocrmypdf package is already in
# the venv; these are the programs it runs, with Tesseract's English data. They are installed
# before the code is copied, so a change to the code does not install them again.
FROM runtime AS ocr
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        tesseract-ocr tesseract-ocr-eng ghostscript qpdf \
    && rm -rf /var/lib/apt/lists/*
COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
USER paperpilot

# The default target, last: every other service stays without OCR.
FROM runtime AS app
COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
USER paperpilot
