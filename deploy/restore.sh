#!/usr/bin/env sh
# Restores a backup into a database. Defaults to a scratch database so restores can be TESTED without touching production.
# Usage: deploy/restore.sh backups/fincore-<stamp>.dump [target-db]   (default target: fincore_restore_check)
# Restoring over production requires the target name explicitly AND CONFIRM=yes, with the API stopped.
set -eu

FILE="${1:?Informe o arquivo .dump}"
TARGET="${2:-fincore_restore_check}"
COMPOSE="${COMPOSE:-docker compose -f docker-compose.prod.yml --env-file .env.production}"

if [ -f "$FILE.sha256" ]; then sha256sum -c "$FILE.sha256"; fi

PROD_DB="$($COMPOSE exec -T postgres sh -c 'echo "$POSTGRES_DB"' | tr -d '\r')"
if [ "$TARGET" = "$PROD_DB" ] && [ "${CONFIRM:-}" != "yes" ]; then
  echo "Recusado: restaurar sobre o banco de produção exige CONFIRM=yes e a API parada." >&2
  exit 1
fi

$COMPOSE exec -T postgres sh -c "dropdb -U \"\$POSTGRES_USER\" --if-exists --force '$TARGET' && createdb -U \"\$POSTGRES_USER\" '$TARGET'"
$COMPOSE exec -T postgres sh -c "pg_restore -U \"\$POSTGRES_USER\" -d '$TARGET' --no-owner --exit-on-error" < "$FILE"

# Sanity check: core tables and migration history are present.
echo "migrações | empresas | movimentos:"
$COMPOSE exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d '$TARGET' -tA" <<'SQL'
SELECT (SELECT count(*) FROM "_prisma_migrations") || ' | ' || (SELECT count(*) FROM "Company") || ' | ' || (SELECT count(*) FROM "AccountMovement");
SQL
echo "Restauração concluída em $TARGET."
