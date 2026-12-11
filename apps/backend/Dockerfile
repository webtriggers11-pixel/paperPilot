FROM python:3.13-slim AS dependencies
WORKDIR /srv
RUN python -m venv /venv
COPY requirements.txt .
RUN /venv/bin/pip install --no-cache-dir --require-hashes -r requirements.txt

FROM python:3.13-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /srv
RUN useradd --system --no-create-home --uid 10001 paperpilot
# A new volume mounted here takes over this owner.
RUN install -d -o paperpilot /data/invoices
COPY --from=dependencies /venv /venv
COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
USER paperpilot
EXPOSE 8000
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
