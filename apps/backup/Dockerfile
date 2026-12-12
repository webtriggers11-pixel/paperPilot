# Backups run on the PostgreSQL image the stack already uses: pg_dump must be at least the
# server's version (ADR-0024). No other dependency.
FROM postgres:18-alpine
COPY --chmod=0755 *.sh /opt/backup/
# /backups is created 0700 for the postgres user, so a new volume starts locked down (AC4).
RUN mkdir -p /backups /data/invoices \
    && chown postgres:postgres /backups && chmod 0700 /backups \
    && chown 10001:10001 /data/invoices
USER postgres
WORKDIR /backups
ENTRYPOINT []
CMD ["/opt/backup/schedule.sh"]
