# Deploying StayDesk to a hotel's server

How to put StayDesk on a cloud server (VPS) for a hotel, keep it backed up,
and update it. Decision Q8: a cloud VPS per pilot; on-premise later.

StayDesk uses Kamra's installer (`deploy/install.sh`, Docker), pointed at the
StayDesk repository. Read the whole page once before the first install.

> **Two traps.** (1) Always pass `KAMRA_GIT_URL` and a StayDesk `KAMRA_BRANCH`:
> the installer's defaults install **upstream Kamra**, and our fork's `main`
> branch is old upstream code. (2) Download the installer to a file and run
> it with `bash`; piped `curl | bash` saves upstream's installer for later
> updates.

## 1. Server

| | Minimum | Recommended (pilot) |
|---|---|---|
| CPU / RAM | 2 vCPU · 4 GB | 4 vCPU · 8 GB |
| Disk | 40 GB SSD | 80 GB SSD |
| OS | Ubuntu 24.04 LTS | Ubuntu 24.04 LTS |

- **Where:** pick the lowest latency from the hotel (test with `ping` from
  the hotel's connection). Before choosing a provider outside Ethiopia, ask
  the product owner: guest data leaving the country may need a decision
  under the Personal Data Protection Proclamation (task *Privacy review*).
- **Domain:** one name per hotel, e.g. `pms.hotelname.et` (or
  `hotelname.staydesk.<our domain>`). Create a DNS **A record** to the
  server's IP before installing.
- **Access:** SSH keys only (no password login); a non-root sudo user.

## 2. Install

```bash
# a release tag of StayDesk, e.g. v1.0.0 - never main
export STAYDESK_REF=develop    # until the first release tag exists

curl -fsSL "https://raw.githubusercontent.com/KenaGetachew/staydesk-pms/${STAYDESK_REF}/deploy/install.sh" -o install.sh
sudo KAMRA_GIT_URL=https://github.com/KenaGetachew/staydesk-pms \
     KAMRA_BRANCH="$STAYDESK_REF" \
     HTTP_PUBLISH_PORT=127.0.0.1:8080 \
     bash install.sh
```

It asks for the **site domain** (the DNS name above), the **admin email**
and an **admin password** (10+ characters; store it in the company
password manager). The first install builds the image on the server:
20–45 minutes.

`HTTP_PUBLISH_PORT=127.0.0.1:8080` keeps the app reachable only through the
HTTPS proxy below. Check with `docker ps`: the frontend port must show
`127.0.0.1:8080->8080`, not `0.0.0.0`. Docker bypasses `ufw`, so this is
what actually keeps port 8080 closed.

What you get (see `deploy/README.md`): MariaDB, Redis, the web, socket.io,
background workers and **the scheduler** in Docker under `/opt/kamra`. The
scheduler must run: it releases unpaid holds, re-checks Chapa payments every
15 minutes and runs the 3 AM night audit.

## 3. HTTPS

Put Caddy in front. It gets and renews the certificate itself.

```bash
sudo apt install -y caddy
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
pms.hotelname.et {
	reverse_proxy 127.0.0.1:8080
}
EOF
sudo systemctl reload caddy
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

Open `https://pms.hotelname.et/kamra`; sign in as `Administrator`.

## 4. First setup on the site

1. `/kamra/setup`: create the property with **country Ethiopia**. The
   Ethiopia pack then gives birr, Addis Ababa time, 15% VAT, Ethiopian IDs
   and the mobile money and bank lists.
2. **Users:** one account per person, with roles (Front Desk, Finance,
   Housekeeping, Hotel Admin…) and cashier PINs. Never share logins: the
   four-eyes rule on payment approval depends on it.
3. **Email:** add an outgoing email account in Desk (`/app/email-account`)
   so password resets and notices reach people.
4. **Chapa:** Settings → Payments (`/kamra/settings/payments`), gateway Chapa: the hotel's **live** secret key
   and a webhook secret. In the Chapa dashboard set the webhook URL shown
   there (`https://<domain>/api/method/kamra.payments.gateway_webhook?gateway=Chapa`)
   and the same secret. Take one small real payment and refund it.
5. **Provider and bank lists:** edit on the Property (Desk) if the hotel
   uses different wallets or banks.
6. Rooms, rates and opening balances: `/kamra/go-live` (import templates).

The full list is `GO_LIVE.md`.

## 5. Backups

Frappe keeps a few local backups, which is not enough: a dead disk takes
them along. Run `deploy/staydesk/backup.sh` nightly. It backs up every site
(database + files), keeps 14 days on the server and copies each night
off-site with rclone.

```bash
sudo install -m 755 deploy/staydesk/backup.sh /opt/kamra/staydesk-backup.sh   # from a checkout,
# or: curl -fsSL https://raw.githubusercontent.com/KenaGetachew/staydesk-pms/${STAYDESK_REF}/deploy/staydesk/backup.sh | sudo tee /opt/kamra/staydesk-backup.sh
sudo apt install -y rclone
sudo rclone config    # create a remote (S3, Backblaze B2, Google Drive...) and a "crypt" remote on top of it
sudo crontab -e
# 30 3 * * * BACKUP_DIR=/var/backups/staydesk RCLONE_REMOTE=offsite-crypt:staydesk /opt/kamra/staydesk-backup.sh >> /var/log/staydesk-backup.log 2>&1
```

Backups hold guest names, phones and ID numbers, so the off-site remote
**must be an rclone `crypt` remote** (encrypted before it leaves the
server). Keep the crypt password in the company password manager: without
it the backups can't be read.

### Restore test: do it before go-live, then every 3 months

On a **staging** server (never production):

```bash
docker cp <backup>/<site>/ <backend-container>:/tmp/restore
docker exec -it <backend-container> bench --site <staging-site> restore \
  /tmp/restore/*-database.sql.gz \
  --with-public-files /tmp/restore/*-files.tar \
  --with-private-files /tmp/restore/*-private-files.tar
docker exec -it <backend-container> bench --site <staging-site> migrate
```

Sign in and check yesterday's folios and the payments report. Record the
date of the test in the hotel's file.

## 6. Updates

```bash
sudo KAMRA_BRANCH=<new StayDesk tag> /opt/kamra/install.sh update
```

`update` backs up every site first and **stops if the backup fails**, then
rebuilds the image from StayDesk at that tag, restarts and migrates. Update
outside the hotel's busy hours (not during check-in or checkout) and check
System Health afterwards. Never update a hotel to an untagged branch.

System Health checks for new releases on the StayDesk repository
(`bench --site <site> set-config update_repo owner/name` to change it).

## 7. Monitoring

- **Uptime:** an external check (e.g. UptimeRobot, free) on
  `https://<domain>/api/method/ping` every 5 minutes, alerting the support
  phone.
- **System Health** (`/kamra/health`): disk, scheduler, installed apps,
  time zone and version. Check it weekly and after every update; check the
  backup log (`/var/log/staydesk-backup.log`) at the same time.
- **Disk:** keep 20% free; the backup folder grows to 14 days of backups.
- **Logs:** `cd /opt/kamra/frappe_docker && docker compose -p kamra logs --tail 200 backend`.

## 8. Releases

Tag a release on `develop` once its evals pass and it has been run on
staging: `git tag v<version>-staydesk.<n>` (e.g. `v2.6.18-staydesk.1`), then
push the tag and create a GitHub release with notes. Hotels are installed
and updated only from tags.
