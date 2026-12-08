#!/bin/sh
# Smoke-test backup and restore on disposable sample data; never connects to a real database.
set -eu
image=${POSTGRES_TEST_IMAGE:-postgres:17}
tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/compflip-restore.XXXXXXXX")
id=
cleanup() {
  if [ -n "$id" ]; then docker rm -f "$id" >/dev/null; fi
  rm -f "$tmpdir/backup.dump"
  rmdir "$tmpdir"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
id=$(docker run -d --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust "$image")
attempt=0
# The official image briefly starts a temporary server during initialization.
# pg_isready alone can succeed against that server just before it shuts down.
until docker logs "$id" 2>&1 | grep -q 'PostgreSQL init process complete; ready for start up' && \
  docker exec "$id" pg_isready -U postgres -d postgres >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then echo 'PostgreSQL did not become ready' >&2; exit 1; fi
  sleep 1
done
docker exec "$id" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE TABLE restore_smoke (id integer PRIMARY KEY, value text NOT NULL); INSERT INTO restore_smoke VALUES (1, 'compflip-restore-check');" >/dev/null
docker exec "$id" pg_dump -U postgres -d postgres -Fc > "$tmpdir/backup.dump"
docker exec "$id" createdb -U postgres restore_target
docker exec -i "$id" pg_restore -U postgres -d restore_target --exit-on-error < "$tmpdir/backup.dump"
result=$(docker exec "$id" psql -U postgres -d restore_target -At -v ON_ERROR_STOP=1 -c 'SELECT id || '"'"':'"'"' || value FROM restore_smoke')
if [ "$result" != '1:compflip-restore-check' ]; then
  echo 'Restored data did not match' >&2
  exit 1
fi
echo 'PostgreSQL dump and restore smoke test passed on disposable data.'
