#!/usr/bin/env bash
set -euo pipefail

: "${AI_INDEX_DB_USER:?AI_INDEX_DB_USER must be configured}"
: "${AI_INDEX_DB_PASSWORD:?AI_INDEX_DB_PASSWORD must be configured}"

psql --set ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv ai_index_user AI_INDEX_DB_USER
\getenv ai_index_password AI_INDEX_DB_PASSWORD
\getenv database_name POSTGRES_DB
SELECT format(
    'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
    :'ai_index_user', :'ai_index_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'ai_index_user')
\gexec
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'ai_index_user', :'ai_index_password')
\gexec
CREATE EXTENSION IF NOT EXISTS vector;
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'database_name', :'ai_index_user')
\gexec
CREATE SCHEMA IF NOT EXISTS ai_index;
SELECT format('ALTER SCHEMA ai_index OWNER TO %I', :'ai_index_user')
\gexec
SET ROLE :"ai_index_user";
\i /opt/ai-indexer/001_event_embeddings.sql
RESET ROLE;
SELECT format('ALTER TABLE ai_index.event_index_state OWNER TO %I', :'ai_index_user')
WHERE to_regclass('ai_index.event_index_state') IS NOT NULL
\gexec
SELECT format('ALTER TABLE ai_index.event_embeddings OWNER TO %I', :'ai_index_user')
WHERE to_regclass('ai_index.event_embeddings') IS NOT NULL
\gexec
SQL
