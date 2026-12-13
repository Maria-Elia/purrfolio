#!/usr/bin/env bash
# Nightly backup of one Purrfolio installation: the database and the processed media.
# Uploads in progress and the built app are not backed up (they come back by themselves).
#
# restic encrypts and deduplicates, and keeps the snapshots in an S3 bucket (Cloudflare R2),
# which only ever sees encrypted data. healthchecks.io emails when a night is missed.
#
# Lies next to docker-compose.prod.yml, e.g. /opt/purrfolio/backup.sh. Cron, as root:
#   30 2 * * * /opt/purrfolio/backup.sh >> /var/log/purrfolio-backup.log 2>&1
# Without root (a shared server, no restic installed): set RESTIC_IN_DOCKER=1, DUMP_DIR and
# BACKUP_ENV to places the user owns, and put the line in that user's crontab.
#
# `backup.sh restic <arguments>` runs restic with these settings, e.g. for deploy/restore.md.
#
# Settings in /etc/purrfolio/backup.env (chmod 600), see deploy/restore.md:
#   RESTIC_REPOSITORY      s3:https://<account>.r2.cloudflarestorage.com/<bucket>
#   RESTIC_PASSWORD        also in the operator's password manager, or the backups are lost
#   AWS_ACCESS_KEY_ID      R2 token with access to this bucket only
#   AWS_SECRET_ACCESS_KEY
#   HEALTHCHECK_URL        https://hc-ping.com/<uuid>
#   DATA_ROOT              the same as in .env, e.g. /srv/purrfolio
#   BACKUP_LIMIT_GB        optional, default 9 (R2's free tier is 10 GB in all). When the
#                          bucket or the data to back up is above it, nothing is uploaded
#                          and healthchecks.io reports the failure.
#   DUMP_DIR               optional, default /var/backups/purrfolio
#   COMPOSE_FILE           optional, as for docker compose, default docker-compose.prod.yml
#   RESTIC_IN_DOCKER       optional, 1 runs restic from its image instead of the host
#   RESTORE_DIR            optional, where `backup.sh restic restore` may write, default
#                          /tmp/purrfolio-restore
set -euo pipefail

cd "$(dirname "$0")"
# shellcheck source=/dev/null
source "${BACKUP_ENV:-/etc/purrfolio/backup.env}"
export RESTIC_REPOSITORY RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY

limit_gb="${BACKUP_LIMIT_GB:-9}"
dumps="${DUMP_DIR:-/var/backups/purrfolio}"
restore_dir="${RESTORE_DIR:-/tmp/purrfolio-restore}"
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
restic_image=restic/restic:0.20.0

# With RESTIC_IN_DOCKER=1, restic runs from its image as the calling user. The folders keep
# their paths inside the container, so snapshots look the same either way.
restic() {
    if [[ "${RESTIC_IN_DOCKER:-0}" != 1 ]]; then
        command restic "$@"
        return
    fi
    local cache="${XDG_CACHE_HOME:-$HOME/.cache}/restic"
    # Made here, or docker would make the missing ones as root.
    install -d -m 700 "$cache" "$restore_dir" "$dumps"
    local mounts=(-v "$dumps:$dumps:ro" -v "${DATA_ROOT}/media:${DATA_ROOT}/media:ro"
        -v "$cache:/cache" -v "$restore_dir:$restore_dir")
    # A repository in a local folder (for trying it out) has to be visible in there too.
    if [[ "$RESTIC_REPOSITORY" == /* ]]; then
        mounts+=(-v "$RESTIC_REPOSITORY:$RESTIC_REPOSITORY")
    fi
    # The server's name, so every night lands in the same group and `forget` can thin it out.
    docker run --rm -i --hostname "$(hostname)" --user "$(id -u):$(id -g)" \
        -e HOME=/tmp -e RESTIC_CACHE_DIR=/cache \
        -e RESTIC_REPOSITORY -e RESTIC_PASSWORD -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY \
        "${mounts[@]}" "$restic_image" "$@"
}

if [[ "${1:-}" == restic ]]; then
    shift
    restic "$@"
    exit
fi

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
docker compose exec -T postgres pg_dump -U purrfolio --format=custom purrfolio \
    > "$dumps/purrfolio.dump.part"
mv "$dumps/purrfolio.dump.part" "$dumps/purrfolio.dump"

# Checked before uploading, so the bucket stays below the limit (and never costs money): at
# most one night's new photos can go past it, and the night after nothing is uploaded.
limit_bytes=$((limit_gb * 1024 * 1024 * 1024))
repository_bytes() {
    restic stats --mode raw-data --json | python3 -c 'import json, sys; print(json.load(sys.stdin)["total_size"])'
}
source_bytes=$(du -scb "$dumps/purrfolio.dump" "${DATA_ROOT}/media" | tail -1 | cut -f1)
if (( source_bytes > limit_bytes )); then
    fail "database and media have $((source_bytes / 1024 / 1024)) MB, more than ${limit_gb} GB, nothing uploaded"
fi
size=$(repository_bytes)
if (( size > limit_bytes )); then
    fail "the backup has $((size / 1024 / 1024)) MB, more than ${limit_gb} GB, nothing uploaded"
fi

restic backup --quiet --tag nightly "$dumps/purrfolio.dump" "${DATA_ROOT}/media"
restic forget --quiet --tag nightly --keep-daily 7 --keep-weekly 4 --keep-monthly 3 --prune

size=$(repository_bytes)
if (( size > limit_bytes )); then
    fail "the backup has $((size / 1024 / 1024)) MB, more than ${limit_gb} GB"
fi

curl -fsS -m 10 --retry 3 "$HEALTHCHECK_URL" > /dev/null
echo "$(date -Is) backup done, $((size / 1024 / 1024)) MB in the repository"
