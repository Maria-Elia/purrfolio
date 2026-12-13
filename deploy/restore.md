# Restore

Backups come from `deploy/backup.sh`: every night a database dump and the media folder go to restic, encrypted, in an R2 bucket. Without the restic password (password manager) they cannot be read.

All commands run on the server as root, with the backup settings loaded:

```sh
set -a; . /etc/purrfolio/backup.env; set +a
restic snapshots --tag nightly
```

On a server without restic and without root (`RESTIC_IN_DOCKER=1`, see `deploy/backup.sh`), run each `restic` command below through the script instead, from the folder it lies in. Restores can only go to `RESTORE_DIR` (default `/tmp/purrfolio-restore`), and the dump lies under `DUMP_DIR` inside it:

```sh
export BACKUP_ENV="$HOME/purrfolio/backup.env"
./backup.sh restic snapshots --tag nightly
./backup.sh restic restore latest --tag nightly --target /tmp/purrfolio-restore
```

## Drill (before the pilot, then every few months)

Restores the newest snapshot next to the running app, into a database of its own. Nothing of the running installation is touched.

```sh
restic restore latest --tag nightly --target /tmp/purrfolio-restore
ls /tmp/purrfolio-restore/var/backups/purrfolio/purrfolio.dump
ls "/tmp/purrfolio-restore${DATA_ROOT}/media" | head

docker run -d --name purrfolio-drill -e POSTGRES_PASSWORD=drill postgres:17-alpine
sleep 5
docker cp /tmp/purrfolio-restore/var/backups/purrfolio/purrfolio.dump purrfolio-drill:/tmp/
docker exec purrfolio-drill createdb -U postgres purrfolio
docker exec purrfolio-drill pg_restore -U postgres --no-owner -d purrfolio /tmp/purrfolio.dump
docker exec purrfolio-drill psql -U postgres -d purrfolio -c "select count(*) from cats"
docker exec purrfolio-drill psql -U postgres -d purrfolio -tAc \
  "select file_key from media where status = 'ready' order by random() limit 1"
```

Check that the number of cats is about what the app shows, and that the file key from the last command has its files in the restored media folder (`<key>-full.webp` or `<key>.mp4`). Then clean up:

```sh
docker rm -f purrfolio-drill
rm -rf /tmp/purrfolio-restore
```

Note the date of the drill in the operator's notes.

## Real restore (lost server or database)

1. Prepare the server as in `docs/operations.md` up to and including `.env`, with the same `SECRET_KEY` and `HOOK_SECRET` if they are still known (otherwise new ones: everyone logs in again).
2. Restore the snapshot: `restic restore latest --tag nightly --target /tmp/purrfolio-restore`.
3. Copy the media: `cp -a "/tmp/purrfolio-restore${DATA_ROOT}/media/." "${DATA_ROOT}/media/"` and give them to uid 1000: `chown -R 1000:1000 "${DATA_ROOT}/media"`.
4. Start only the database, load the dump, then everything:

```sh
cd /opt/purrfolio
docker compose -f docker-compose.prod.yml up -d postgres
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_restore -U purrfolio -d purrfolio --clean --if-exists --no-owner \
  < /tmp/purrfolio-restore/var/backups/purrfolio/purrfolio.dump
docker compose -f docker-compose.prod.yml up -d
```

5. Log in, open a cat with photos, open the admin history. Remove `/tmp/purrfolio-restore`.

Uploads that were in progress during the loss are gone; the phones that sent them show them as failed and can send them again.
