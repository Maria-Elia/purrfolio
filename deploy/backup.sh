#!/usr/bin/env bash
# Nightly backup of one Purrfolio installation: the database and the processed media.
# Uploads in progress and the built app are not backed up (they come back by themselves).
#
# restic encrypts and deduplicates, and keeps the snapshots in an S3 bucket (Cloudflare R2),
# which only ever sees encrypted data. healthchecks.io emails when a night is missed.
#
# Lies next to docker-compose.prod.yml, e.g. /opt/purrfolio/backup.sh. Cron, as root:
#   30 2 * * * /opt/purrfolio/backup.sh >> /var/log/purrfolio-backup.log 2>&1
# Settings in /etc/purrfolio/backup.env (chmod 600), see deploy/restore.md:
#   RESTIC_REPOSITORY      s3:https://<account>.r2.cloudflarestorage.com/<bucket>
#   RESTIC_PASSWORD        also in the operator's password manager, or the backups are lost
#   AWS_ACCESS_KEY_ID      R2 token with access to this bucket only
#   AWS_SECRET_ACCESS_KEY
#   HEALTHCHECK_URL        https://hc-ping.com/<uuid>
#   DATA_ROOT              the same as in .env, e.g. /srv/purrfolio
#   BACKUP_LIMIT_GB        optional, default 9 (R2's free tier is 10 GB)
set -euo pipefail

cd "$(dirname "$0")"
# shellcheck source=/dev/null
source "${BACKUP_ENV:-/etc/purrfolio/backup.env}"
export RESTIC_REPOSITORY RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY

limit_gb="${BACKUP_LIMIT_GB:-9}"
dumps=/var/backups/purrfolio
compose=(docker compose -f docker-compose.prod.yml)

fail() {
    echo "$(date -Is) backup failed: $1" >&2
    curl -fsS -m 10 --retry 3 --data-raw "$1" "${HEALTHCHECK_URL}/fail" > /dev/null || true
    exit 1
}
trap 'fail "line $LINENO"' ERR

echo "$(date -Is) backup starts"
install -d -m 700 "$dumps"

# A consistent dump while the app runs. Written beside the old one, so a failed dump
# never replaces a good one.
"${compose[@]}" exec -T postgres pg_dump -U purrfolio --format=custom purrfolio \
    > "$dumps/purrfolio.dump.part"
mv "$dumps/purrfolio.dump.part" "$dumps/purrfolio.dump"

restic backup --quiet --tag nightly "$dumps/purrfolio.dump" "${DATA_ROOT}/media"
restic forget --quiet --tag nightly --keep-daily 7 --keep-weekly 4 --keep-monthly 3 --prune

size=$(restic stats --mode raw-data --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["total_size"])')
if (( size > limit_gb * 1024 * 1024 * 1024 )); then
    fail "the backup has $((size / 1024 / 1024)) MB, more than ${limit_gb} GB"
fi

curl -fsS -m 10 --retry 3 "$HEALTHCHECK_URL" > /dev/null
echo "$(date -Is) backup done, $((size / 1024 / 1024)) MB in the repository"
