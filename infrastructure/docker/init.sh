#!/bin/sh
(
set -eu

# Executed once by the official image on an empty data directory.
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set ON_ERROR_STOP=1 \
  --set catalog_password="$CATALOG_DB_PASSWORD" --set benchmark_password="$BENCHMARK_DB_PASSWORD" <<'SQL'
CREATE ROLE catalog_service LOGIN PASSWORD :'catalog_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE benchmark_service LOGIN PASSWORD :'benchmark_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE DATABASE catalog OWNER catalog_service;
CREATE DATABASE benchmark OWNER benchmark_service;
REVOKE CONNECT ON DATABASE postgres, compflip, catalog, benchmark FROM PUBLIC;
GRANT CONNECT ON DATABASE catalog TO catalog_service;
GRANT CONNECT ON DATABASE benchmark TO benchmark_service;
SQL
)
