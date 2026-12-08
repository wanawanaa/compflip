#!/usr/bin/env bash
set -euo pipefail

# The running catalog container supplies the application and its generated Prisma
# client. All writes below target a new database in an independent container.
compose=(docker compose -f docker-compose.dev.yml)
catalog_id=$("${compose[@]}" ps -q catalog)
if [[ -z "$catalog_id" ]]; then
  echo 'The catalog container must be running before this test.' >&2
  exit 1
fi

networks=$(docker inspect --format '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$catalog_id")
if [[ -z "$networks" || "$networks" == *$'\n'* ]]; then
  echo 'Expected catalog to be attached to exactly one Docker network.' >&2
  exit 1
fi

test_name="compflip-catalog-test-$$-${RANDOM}"
test_id=''
cleanup() {
  if [[ -n "$test_id" ]]; then
    # --rm removes this container and its anonymous data volume when it stops.
    docker stop --time 2 "$test_id" >/dev/null 2>&1 || docker rm -f "$test_id" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

test_id=$(docker run --detach --rm \
  --name "$test_name" --network "$networks" \
  --env POSTGRES_USER=catalog_test \
  --env POSTGRES_PASSWORD=catalog-integration-only \
  --env POSTGRES_DB=catalog_test \
  postgres:17)

ready=false
for _ in {1..30}; do
  # A socket-only pg_isready can succeed against the temporary initialization
  # server, before PostgreSQL restarts to accept network connections.
  if docker exec -e PGPASSWORD=catalog-integration-only "$test_id" \
    psql -h 127.0.0.1 -U catalog_test -d catalog_test -c 'SELECT 1' >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [[ "$ready" != true ]]; then
  echo 'The disposable PostgreSQL container did not become ready.' >&2
  exit 1
fi

test_url="postgresql://catalog_test:catalog-integration-only@${test_name}:5432/catalog_test"
run_catalog() {
  "${compose[@]}" exec -T \
    -e DATABASE_URL="$test_url" \
    -e CATALOG_TEST_DATABASE_URL="$test_url" \
    catalog "$@"
}

# Running migrations twice also checks that a second deployment is a no-op.
run_catalog pnpm --filter @compflip/catalog-service db:migrate
run_catalog pnpm --filter @compflip/catalog-service db:migrate
run_catalog pnpm --filter @compflip/catalog-service test
