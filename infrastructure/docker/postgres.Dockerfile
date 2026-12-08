FROM postgres:17
COPY --chmod=0644 infrastructure/docker/init.sh /docker-entrypoint-initdb.d/10-compflip.sh
