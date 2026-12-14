# Running Purrfolio

One installation serves one rescue: its own server folder, database, domain and costs. This guide assumes a small Linux server (2 vCPU, 4 GB RAM is plenty) that may also run other projects behind one shared Caddy.

```
Phone ──HTTPS──> Caddy (shared) ──> purrfolio-api   FastAPI, link previews, media check
                                 ──> purrfolio-tusd  resumable uploads
                                 ──> /srv/purrfolio/web, /srv/purrfolio/media  files
                 worker   photos, videos, emails, translations, nightly clean-up
                 postgres own database, reachable only by api and worker
```

## 1. Prepare the server (once)

- SSH with keys only: in `/etc/ssh/sshd_config` set `PasswordAuthentication no` and `PermitRootLogin no`, then `systemctl reload ssh`.
- Firewall: `ufw default deny incoming && ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable`.
- `apt install fail2ban unattended-upgrades restic curl python3` and `dpkg-reconfigure -plow unattended-upgrades`.
- Docker Engine with the compose plugin from Docker's own repository.
- Docker logs: the compose file keeps at most 14 files of 10 MB per container.

## 2. The shared Caddy (once per server)

If the server has no Caddy yet, a minimal one in `/opt/caddy/docker-compose.yml`:

```yaml
services:
  caddy:
    image: caddy:2.10-alpine
    restart: unless-stopped
    ports: ["80:80", "443:443", "443:443/udp"]
    env_file: .env            # PURRFOLIO_HOOK_SECRET=<the HOOK_SECRET of Purrfolio's .env>
                              # PURRFOLIO_ANALYTICS_ORIGIN=<see section 8, else leave out>
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - /opt/purrfolio/security-headers.caddy:/etc/caddy/purrfolio-headers.caddy:ro
      - /opt/purrfolio/purrfolio-routes.caddy:/etc/caddy/purrfolio-routes.caddy:ro
      - /srv/purrfolio/web:/srv/purrfolio/web:ro
      - /srv/purrfolio/media:/srv/purrfolio/media:ro
      - data:/data
      - config:/config
    networks: [caddy]
volumes: { data: {}, config: {} }
networks:
  caddy:
    name: caddy
```

Copy the block from `deploy/Caddyfile.example` into `/opt/caddy/Caddyfile` and replace `purrfolio.example.org` with the real domain. An existing Caddy needs the same: the `caddy` network, the four mounts and `PURRFOLIO_HOOK_SECRET`.

### 2b. Behind nginx-proxy instead

If the server already runs [nginx-proxy](https://github.com/nginx-proxy/nginx-proxy) with acme-companion in front of everything, skip section 2. `deploy/docker-compose.nginx-proxy.yml` adds a small Caddy of Purrfolio's own: nginx-proxy finds it by its `VIRTUAL_HOST`, does HTTPS and the certificate, and sends it the traffic over HTTP. Purrfolio's headers and routes stay the same as behind a shared Caddy.

- In `.env`: `APP_DOMAIN` (e.g. `katzen.example.org`), `PROXY_NETWORK` (the network nginx-proxy is on, see `docker network ls`), `LETSENCRYPT_EMAIL` (if acme-companion has no default address). `CADDY_NETWORK` is not used.
- Copy `deploy/Caddyfile.nginx-proxy` and `deploy/purrfolio-routes.caddy` next to the other files in `/opt/purrfolio` (section 4).
- nginx-proxy accepts request bodies of 1 MB by default. Uploads come in pieces of up to 5 MB, so add a file named exactly like the domain to nginx-proxy's `vhost.d` folder, e.g. `vhost.d/katzen.example.org`:

  ```nginx
  client_max_body_size 8m;
  proxy_request_buffering off;
  ```

- Every `docker compose` command in this guide then names both files:

  ```sh
  docker compose -f docker-compose.prod.yml -f docker-compose.nginx-proxy.yml up -d
  ```

## 3. Domain and email (before the first deploy)

- **A record** for the app's domain (e.g. `katzen.example.org`) pointing to the server. Caddy gets the certificate by itself.
- **Brevo** (or another SMTP service): add the sending domain, then the records it shows: SPF, DKIM, DMARC.
  If the domain already has an SPF record, add Brevo's `include:` to it. Two SPF records break email for the whole domain.
- Sender: `MAIL_FROM=Rescue name <noreply@example.org>`, answers go to `MAIL_REPLY_TO` (the rescue's own address).

## 4. First deploy

```sh
mkdir -p /opt/purrfolio /srv/purrfolio/{uploads,media,web}
chown -R 1000:1000 /srv/purrfolio          # the containers run as uid 1000
cd /opt/purrfolio
# from the repository: deploy/docker-compose.prod.yml, deploy/security-headers.caddy,
# deploy/purrfolio-routes.caddy, deploy/backup.sh, .env.example (as .env)
# behind nginx-proxy also: deploy/docker-compose.nginx-proxy.yml, deploy/Caddyfile.nginx-proxy
chmod 600 .env
```

Fill in `.env` (everything in `.env.example` that production needs):

| Name | Value |
|---|---|
| `SECRET_KEY`, `HOOK_SECRET`, `POSTGRES_PASSWORD` | each `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `OPERATOR_EMAIL` | the operator's address. This account exists from the start |
| `APP_URL` | `https://katzen.example.org` |
| `ORG_NAME`, `REGIONS`, `VACCINES` | the rescue's name and lists |
| `SOURCE_URL` | the public repository of the code that runs (AGPL), e.g. `https://github.com/<owner>/purrfolio` |
| `ORG_ADDRESS`, `PRIVACY_EMAIL` | the rescue's postal address and privacy contact, named as controller on the app's privacy page `/datenschutz` (required) |
| `PROCESSORS` | who receives personal data for the rescue (host, email service, backup storage), separated by semicolons, as in the AVV/DPA |
| `MAIL_FROM`, `MAIL_REPLY_TO`, `SMTP_*` | from Brevo |
| `IMAGE_REGISTRY`, `PURRFOLIO_VERSION` | `ghcr.io/<owner>`, `v1.0.0` |
| `DATA_ROOT`, `CADDY_NETWORK` | `/srv/purrfolio`, `caddy` |
| `TRANSLATION_PROVIDER`, `DEEPL_API_KEY`, `MICROSOFT_TRANSLATOR_*` | `none` at first, see 7 |
| `WORKER_CPUS`, `WORKER_MEMORY`, … | empty, or lower on a small server shared with other projects (values in `.env.example`) |

```sh
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps        # api healthy, web exited (0)
```

Then restart (or reload) Caddy so it picks up the new block. Behind nginx-proxy there is nothing to do: it notices the new container by itself.

**First steps in the app:** open the domain, log in with `OPERATOR_EMAIL` (a code comes by email). Under Admin, Settings: the link to the rescue's Impressum (required by § 5 DDG, the footer shows it on every page) and to its website's privacy policy. Under Admin, Team: invite the admins and rescuers.

**Legal pages:** the app has its own privacy page at `/datenschutz`, built from the settings above, the retention settings and whether translation is on. Read it once after the first deploy. Without a statistics service there is no banner: the app only stores what it needs to work (the login cookie, the chosen language, a question draft, the gallery order of the visit, the offline copy), which needs no consent under § 25(2) no. 2 TDDDG. A statistics service (see 8) brings a consent banner, and the script loads only after consent. Adding external fonts or embeds would also need consent. The page is a draft for the rescue to approve, not legal advice.

## 5. Updates and rollback

```sh
cd /opt/purrfolio
sed -i 's/^PURRFOLIO_VERSION=.*/PURRFOLIO_VERSION=v1.1.0/' .env
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

Migrations run when the API starts. Rollback: set the previous version and run the same commands. A release whose notes say it changes the database can only go back with a restore (`deploy/restore.md`).

## 6. Backups and monitoring

- **Backups:** `deploy/backup.sh` (settings and cron line at its top). R2 bucket with a token for this bucket only. The restic password goes into the password manager too. Initialise once: `set -a; . /etc/purrfolio/backup.env; set +a; restic init`. Run the drill in `deploy/restore.md` before the pilot.
- **Without root** (a server shared with other projects, no restic installed): `RESTIC_IN_DOCKER=1` in `backup.env` runs restic from its image as the calling user. Set `DUMP_DIR` and `RESTORE_DIR` to folders that user owns, keep `backup.env` beside the app with `chmod 600`, pass it as `BACKUP_ENV`, and put the cron line in that user's crontab. Behind nginx-proxy, add `COMPOSE_FILE=docker-compose.prod.yml:docker-compose.nginx-proxy.yml`.
- **healthchecks.io:** one check, daily with a grace time of a few hours, its URL in `backup.env`. It emails when a night is missed, and the script reports failures. Above `BACKUP_LIMIT_GB` (default 9, R2 is free up to 10 GB in all) it uploads nothing and reports that instead.
- **Uptime:** an external check every 5 minutes on `https://<domain>/api/health` (healthchecks.io, UptimeRobot or similar).
- **Disk:** a cron line that complains at 80 %, e.g. `0 * * * * [ "$(df --output=pcent / | tail -1 | tr -dc 0-9)" -lt 80 ] || curl -fsS https://hc-ping.com/<uuid>/fail`.
- **Logs:** `docker compose -f docker-compose.prod.yml logs --since 1h api worker`. Requests to `/internal/*` and the health check are not logged.

## 7. Translation (optional)

Only a cat's description and nature are translated, never questions or answers. Before turning it on: read the provider's terms (what happens to the texts), add the provider to `PROCESSORS`, and tell the rescuers not to write names or phone numbers into cat texts (the app reminds them while translation is on). The privacy page names the provider by itself.

**DeepL:** `TRANSLATION_PROVIDER=deepl` and `DEEPL_API_KEY`. The free API has a one-time allowance, after that it costs money.

**Microsoft Translator (stays free):** in the Azure portal create a Translator resource with pricing tier **F0** (2 million characters a month; when they are used up, it stops instead of billing) in an EU region such as Germany West Central. Under Networking choose "Selected networks" and enter the server's IP address, so a leaked key is useless elsewhere. Then set `TRANSLATION_PROVIDER=microsoft`, `MICROSOFT_TRANSLATOR_KEY` (key 1), `MICROSOFT_TRANSLATOR_REGION` (e.g. `germanywestcentral`) and, because of the firewall, `MICROSOFT_TRANSLATOR_URL=https://<name>.cognitiveservices.azure.com/translator/text/v3.0/translate`. Keep Microsoft's data processing addendum (DPA) with the other contracts. A budget alert of 1 € under Cost Management warns if someone ever switches to a paid tier.

Then `docker compose -f docker-compose.prod.yml up -d`, and as operator under Admin, Settings: Translation on, and a monthly limit below the provider's (DeepL free: 500,000; Microsoft F0: 2,000,000). Texts saved from then on are translated. When the limit is reached, the operator gets an email and translation waits for the next month.

## 8. Statistics (optional)

The app counts nothing by itself. With a statistics service set, every visitor first sees a banner ("Dürfen wir zählen?") with two equal buttons; the script loads only after "Erlauben". "Statistik" in the footer and the privacy page reopen the choice, and declining later stops the counting at once. The privacy page then describes the chosen service.

- **Plausible** (hosted in the EU, paid): sign a DPA with Plausible Insights OÜ and add the site. `ANALYTICS_PROVIDER=plausible`, `ANALYTICS_SCRIPT_URL=https://plausible.io/js/script.js`, `ANALYTICS_SITE_ID=<the domain>`, and in Caddy's environment `PURRFOLIO_ANALYTICS_ORIGIN=https://plausible.io`.
- **Umami** (open source, on your own server, no third party): run it next to Purrfolio behind the shared Caddy. `ANALYTICS_PROVIDER=umami`, `ANALYTICS_SCRIPT_URL=https://<umami domain>/script.js`, `ANALYTICS_SITE_ID=<website id>`, and `PURRFOLIO_ANALYTICS_ORIGIN=https://<umami domain>`. Served under the app's own domain (`/stats/script.js`), the origin is `'self'` and Caddy needs nothing extra.

- **GoatCounter** (open source, no cookies, nothing stored in the browser): either its hosted service at goatcounter.com (free for reasonable use, run by Martin Tournoij in Ireland on Hetzner servers in Finland and Germany; it offers no DPA, so ask before relying on it) or your own instance. `ANALYTICS_PROVIDER=goatcounter`, `ANALYTICS_SCRIPT_URL=https://gc.zgo.at/count.js` (or a copy of count.js on your own domain), `ANALYTICS_SITE_ID=https://<code>.goatcounter.com/count` (or your instance's `/count`), and `PURRFOLIO_ANALYTICS_ORIGIN="https://gc.zgo.at https://<code>.goatcounter.com"`, both origins in one value. The app counts each page change itself, without query strings. The privacy page names the hosted service when the count address ends in `.goatcounter.com`, otherwise your own server.

Then `docker compose -f docker-compose.prod.yml up -d` and restart Caddy. Check the privacy page and the banner once. Don't add any other tracking, fonts or embeds without asking the rescue: the banner and the privacy page only cover what is described here.
