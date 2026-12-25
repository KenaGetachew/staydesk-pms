#!/usr/bin/env bash
# StayDesk off-site backup for a server installed with deploy/install.sh.
#
# Every site's database + public and private files are backed up inside the
# running backend container, copied out to BACKUP_DIR on the host, then (if
# RCLONE_REMOTE is set) copied off the server with rclone. Local copies older
# than KEEP_DAYS are deleted. A failure exits non-zero, so cron mails it.
#
# Backups hold guest personal data (names, phones, ID numbers): point
# RCLONE_REMOTE at an rclone "crypt" remote so the off-site copy is encrypted.
#
#   sudo BACKUP_DIR=/var/backups/staydesk RCLONE_REMOTE=offsite-crypt:staydesk \
#        /opt/kamra/staydesk-backup.sh
#
# Nightly at 03:30 (after the 3 AM night audit), as root:
#   30 3 * * * BACKUP_DIR=/var/backups/staydesk RCLONE_REMOTE=offsite-crypt:staydesk /opt/kamra/staydesk-backup.sh >> /var/log/staydesk-backup.log 2>&1
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/staydesk}"
KEEP_DAYS="${KEEP_DAYS:-14}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"
PROJECT="${COMPOSE_PROJECT:-kamra}"

die() { echo "staydesk-backup: $*" >&2; exit 1; }

backend=$(docker ps -q \
  --filter "label=com.docker.compose.project=${PROJECT}" \
  --filter "label=com.docker.compose.service=backend" | head -1)
[ -n "$backend" ] || die "the ${PROJECT} backend container is not running"

stamp=$(date +%Y%m%d-%H%M%S)
inside="/tmp/staydesk-backup-${stamp}"
dest="${BACKUP_DIR}/${stamp}"
mkdir -p "$dest"

# every directory under sites/ that has a site_config.json is a site
sites=$(docker exec "$backend" bash -c \
  'for d in sites/*/; do [ -f "${d}site_config.json" ] && basename "$d"; done')
[ -n "$sites" ] || die "no sites found in the backend container"

for site in $sites; do
  echo "$(date -Is) backing up ${site}"
  docker exec "$backend" bench --site "$site" backup --with-files \
    --backup-path "${inside}/${site}" >/dev/null
  docker cp "${backend}:${inside}/${site}" "${dest}/${site}"
done
docker exec "$backend" rm -rf "$inside"

# a backup with an empty database dump is no backup
for site in $sites; do
  db=$(ls "${dest}/${site}"/*-database*.sql.gz 2>/dev/null | head -1)
  [ -n "$db" ] && [ -s "$db" ] || die "no database dump for ${site} in ${dest}"
done
echo "$(date -Is) local copy: ${dest} ($(du -sh "$dest" | cut -f1))"

if [ -n "$RCLONE_REMOTE" ]; then
  command -v rclone >/dev/null || die "RCLONE_REMOTE is set but rclone is not installed"
  rclone copy "$dest" "${RCLONE_REMOTE}/${stamp}" --transfers 2
  echo "$(date -Is) off-site copy: ${RCLONE_REMOTE}/${stamp}"
else
  echo "$(date -Is) WARNING: RCLONE_REMOTE not set - this backup is only on this server" >&2
fi

find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_DAYS" -exec rm -rf {} +
