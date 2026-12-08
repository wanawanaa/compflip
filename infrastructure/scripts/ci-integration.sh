#!/usr/bin/env bash
set -euo pipefail
compose=(docker compose -f docker-compose.dev.yml)
retry() {
  local attempt
  for attempt in {1..15}; do
    if "$@"; then return 0; fi
    sleep 2
  done
  return 1
}

# Every run uses the disposable CI stack, including its databases and volumes.
"${compose[@]}" exec -T catalog pnpm --filter @compflip/catalog-service db:migrate
"${compose[@]}" exec -T benchmark pnpm --filter @compflip/benchmark-service db:migrate
bash infrastructure/scripts/test-catalog-integration.sh
for service in catalog benchmark; do
  retry "${compose[@]}" exec -T "$service" node -e '
    fetch("http://127.0.0.1:3000/ready")
      .then(async r => { const b = await r.json(); if (!r.ok || b.checks?.postgres !== "ok") throw Error("PostgreSQL readiness failed"); })
      .catch(e => { console.error(e.message); process.exitCode = 1; });'
done
bash infrastructure/scripts/check-databases.sh
retry "${compose[@]}" exec -T worker node -e '
  fetch("http://127.0.0.1:3000/ready").then(async r => {
    const b = await r.json();
    if (r.status !== 503 || b.dependencies?.redis !== "ok" || b.dependencies?.s3Transport !== "ok" || b.dependencies?.s3Bucket !== "not_configured") throw Error("Worker dependency check failed");
  }).catch(e => { console.error(e.message); process.exitCode = 1; });'
for path in ru en api/health; do
  retry curl --fail --silent --show-error --output /dev/null "http://127.0.0.1:3000/$path"
done
