#!/usr/bin/env bash
set -euo pipefail

psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv realtime_user POSTGRES_REALTIME_USER
\getenv realtime_password POSTGRES_REALTIME_PASSWORD
\getenv realtime_db POSTGRES_REALTIME_DB
CREATE ROLE :"realtime_user" LOGIN PASSWORD :'realtime_password';
CREATE DATABASE :"realtime_db" OWNER :"realtime_user";
SQL
