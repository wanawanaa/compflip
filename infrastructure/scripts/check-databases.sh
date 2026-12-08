#!/bin/sh
# Run after docker compose -f docker-compose.dev.yml up --build -d.
set -eu
compose() { docker compose -f docker-compose.dev.yml "$@"; }
compose exec -T postgres sh -ec '
  PGPASSWORD="$CATALOG_DB_PASSWORD" psql -h localhost -U catalog_service -d catalog -v ON_ERROR_STOP=1 -c "SELECT 1" >/dev/null
  PGPASSWORD="$BENCHMARK_DB_PASSWORD" psql -h localhost -U benchmark_service -d benchmark -v ON_ERROR_STOP=1 -c "SELECT 1" >/dev/null
  if PGPASSWORD="$CATALOG_DB_PASSWORD" psql -h localhost -U catalog_service -d benchmark -c "SELECT 1" >/dev/null 2>&1; then
    echo "catalog role can access benchmark database" >&2; exit 1
  fi
  if PGPASSWORD="$BENCHMARK_DB_PASSWORD" psql -h localhost -U benchmark_service -d catalog -c "SELECT 1" >/dev/null 2>&1; then
    echo "benchmark role can access catalog database" >&2; exit 1
  fi
'
for service in catalog benchmark; do
  compose exec -T "$service" node -e "fetch('http://127.0.0.1:3000/ready').then(async r => {const body = await r.text(); if (!r.ok) throw new Error(body); console.log(body)}).catch(e => {console.error(e); process.exit(1)})"
done
