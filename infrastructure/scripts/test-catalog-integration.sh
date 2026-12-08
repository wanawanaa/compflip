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

# Curation is exercised against a second, empty database in the same disposable
# container. It must never use the application's running database.
docker exec -e PGPASSWORD=catalog-integration-only "$test_id" \
  createdb -h 127.0.0.1 -U catalog_test curation_test
curation_url="postgresql://catalog_test:catalog-integration-only@${test_name}:5432/curation_test"
"${compose[@]}" exec -T -e DATABASE_URL="$curation_url" \
  catalog pnpm --filter @compflip/catalog-service db:migrate

curation_psql() {
  docker exec -i -e PGPASSWORD=catalog-integration-only "$test_id" \
    psql -X -h 127.0.0.1 -U catalog_test -d curation_test -v ON_ERROR_STOP=1 "$@"
}

# This deliberately collides with one curated slug. Rerunning the curation
# must neither publish it nor verify or add any of its sources.
curation_psql -q <<'SQL'
WITH device AS (
  INSERT INTO "Device" (id, kind, slug, name, manufacturer, status, "createdAt", "updatedAt")
  VALUES ('00000000-0000-4000-8000-000000000001', 'CPU', 'intel-core-i5-12400',
          'Existing test draft', 'Test manufacturer', 'DRAFT', '2020-01-01', '2020-01-02')
  RETURNING id
), source AS (
  INSERT INTO "Source" (id, url, "retrievedAt", "verificationStatus")
  VALUES ('00000000-0000-4000-8000-000000000002', 'https://example.invalid/pending',
          '2020-01-03', 'PENDING')
  RETURNING id
)
INSERT INTO "DeviceSource" ("deviceId", "sourceId") SELECT device.id, source.id FROM device, source;
SQL

curation_file=services/catalog-service/curation/2026-12-08-initial-models.sql
curation_psql -q < "$curation_file"
snapshot_query='SELECT d.id, d.kind, d.slug, d.name, d.manufacturer, d.status, d."createdAt", d."updatedAt", s.id, s.url, s."retrievedAt", s."verificationStatus" FROM "Device" d JOIN "DeviceSource" ds ON ds."deviceId" = d.id JOIN "Source" s ON s.id = ds."sourceId" ORDER BY d.slug, s.id;'
first_snapshot=$(curation_psql -At -c "$snapshot_query")
curation_psql -q < "$curation_file"
second_snapshot=$(curation_psql -At -c "$snapshot_query")
if [[ "$first_snapshot" != "$second_snapshot" ]]; then
  echo 'Curation changed existing device or source data on the second run.' >&2
  exit 1
fi

curation_psql -q <<'SQL'
DO $$
BEGIN
  IF (SELECT count(*) FROM "Device") <> 5
     OR (SELECT count(*) FROM "Device" WHERE status = 'PUBLISHED') <> 4
     OR (SELECT count(*) FROM "Source") <> 5
     OR (SELECT count(*) FROM "Source" WHERE "verificationStatus" = 'VERIFIED') <> 4
     OR (SELECT count(*) FROM "DeviceSource") <> 5 THEN
    RAISE EXCEPTION 'Unexpected number or status of curated devices and sources';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM "Device" d
    JOIN "DeviceSource" ds ON ds."deviceId" = d.id
    JOIN "Source" s ON s.id = ds."sourceId"
    WHERE d.id = '00000000-0000-4000-8000-000000000001'
      AND d.kind = 'CPU' AND d.slug = 'intel-core-i5-12400'
      AND d.name = 'Existing test draft' AND d.manufacturer = 'Test manufacturer'
      AND d.status = 'DRAFT' AND d."createdAt" = TIMESTAMP '2020-01-01'
      AND d."updatedAt" = TIMESTAMP '2020-01-02'
      AND s.id = '00000000-0000-4000-8000-000000000002'
      AND s.url = 'https://example.invalid/pending'
      AND s."retrievedAt" = TIMESTAMP '2020-01-03' AND s."verificationStatus" = 'PENDING'
  ) OR (SELECT count(*) FROM "DeviceSource" WHERE "deviceId" = '00000000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'Pre-existing draft or pending source was changed';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "Device" d WHERE d.status = 'PUBLISHED'
      AND (SELECT count(*) FROM "DeviceSource" ds JOIN "Source" s ON s.id = ds."sourceId"
           WHERE ds."deviceId" = d.id AND s."verificationStatus" = 'VERIFIED') <> 1
  ) OR EXISTS (
    SELECT 1 FROM "Source" s WHERE NOT EXISTS (SELECT 1 FROM "DeviceSource" ds WHERE ds."sourceId" = s.id)
  ) THEN
    RAISE EXCEPTION 'Curated devices must have one verified source and no source may be orphaned';
  END IF;
END $$;
SQL
echo 'Curation integration checks passed.'
