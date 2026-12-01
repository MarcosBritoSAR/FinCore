#!/usr/bin/env sh
# Logical backup of the production database (custom format, compressed).
# Usage: deploy/backup.sh [output-dir]      (default: ./backups)
# Schedule daily via cron/systemd timer and copy the file to off-site storage (object storage with versioning).
set -eu

OUT_DIR="${1:-./backups}"
COMPOSE="${COMPOSE:-docker compose -f docker-compose.prod.yml --env-file .env.production}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$OUT_DIR/fincore-$STAMP.dump"
RETENTION_DAYS="${RETENTION_DAYS:-35}"

mkdir -p "$OUT_DIR"
$COMPOSE exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=9 --no-owner' > "$FILE"

# A dump that cannot be listed is not a backup.
$COMPOSE exec -T postgres pg_restore --list < "$FILE" > /dev/null
sha256sum "$FILE" > "$FILE.sha256"
find "$OUT_DIR" -name 'fincore-*.dump*' -mtime +"$RETENTION_DAYS" -delete

echo "Backup criado: $FILE ($(du -h "$FILE" | cut -f1))"
