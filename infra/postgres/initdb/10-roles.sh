#!/bin/sh
# Runs ONCE, only when the data directory is empty (postgres image initdb hook), as OS user "postgres".
# Creates least-privilege roles. Passwords come from Docker secrets files, never from env or the repo.
#   ss_owner    owns the database/schema; used only by the one-shot migrate job (DDL)
#   ss_app      runtime API role: SELECT/INSERT/UPDATE/DELETE on tables, sequences; no DDL, no superuser
#   ss_readonly NOLOGIN group for read-only checks (enable explicitly if ever needed)
set -eu

APP_PW_FILE="${SS_APP_PASSWORD_FILE:-/run/secrets/pg_app_password}"
OWNER_PW_FILE="${SS_OWNER_PASSWORD_FILE:-/run/secrets/pg_owner_password}"
for f in "$APP_PW_FILE" "$OWNER_PW_FILE"; do
  if [ ! -s "$f" ]; then
    echo "10-roles.sh: missing or empty secret file $f" >&2
    exit 1
  fi
done
# Passwords are read by psql itself (backtick \set), so they never appear in any process argv.
export APP_PW_FILE OWNER_PW_FILE

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v db="$POSTGRES_DB" <<'SQL'
\set app_pw `cat "$APP_PW_FILE"`
\set owner_pw `cat "$OWNER_PW_FILE"`
CREATE ROLE ss_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'owner_pw' CONNECTION LIMIT 3;
CREATE ROLE ss_app   LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw'   CONNECTION LIMIT 10;
CREATE ROLE ss_readonly NOLOGIN;

ALTER DATABASE :"db" OWNER TO ss_owner;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO ss_app, ss_readonly;

ALTER ROLE ss_app SET statement_timeout = '15s';
ALTER ROLE ss_app SET lock_timeout = '5s';
ALTER ROLE ss_app SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE ss_owner SET lock_timeout = '10s';
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
-- PG 15+: schema public is owned by pg_database_owner (now ss_owner); PUBLIC has no CREATE.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ss_app, ss_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE ss_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ss_app;
ALTER DEFAULT PRIVILEGES FOR ROLE ss_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO ss_app;
ALTER DEFAULT PRIVILEGES FOR ROLE ss_owner IN SCHEMA public
  GRANT SELECT ON TABLES TO ss_readonly;
SQL

echo "10-roles.sh: roles ss_owner, ss_app, ss_readonly created"
