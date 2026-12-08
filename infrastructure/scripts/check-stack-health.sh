#!/bin/sh
# Run on the host; pass the same Compose options used for the stack.
set -eu

failed=0
for service in traefik web catalog benchmark worker catalog_db benchmark_db redis garage; do
  id=$(docker compose "$@" ps -q "$service")
  if [ -z "$id" ]; then
    printf '%s: missing\n' "$service" >&2
    failed=1
    continue
  fi
  status=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$id")
  printf '%s: %s\n' "$service" "$status"
  if [ "$status" != 'running healthy' ]; then
    failed=1
  elif [ "$service" = worker ]; then
    # Its image healthcheck is liveness only; readiness includes Redis and Garage.
    if ! docker exec "$id" node -e "fetch('http://127.0.0.1:3000/ready',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
      printf '%s: readiness failed\n' "$service" >&2
      failed=1
    fi
  fi
done
exit "$failed"
