# Purrfolio

Cat profiles for animal rescues: rescuers maintain their cats' photos, videos and details from their phones; adopters browse and ask questions.

Built first for Hope for Paws Kreta e.V. Open source under AGPL-3.0.

Status: ready for a pilot.

## Development

Requirements: [uv](https://docs.astral.sh/uv/), Docker, ffmpeg (`winget install Gyan.FFmpeg`).

```powershell
Copy-Item .env.example .env   # then fill in SECRET_KEY, OPERATOR_EMAIL and HOOK_SECRET
docker compose -f deploy/docker-compose.dev.yml up -d   # Postgres :5433, tusd :1080
cd api
uv sync
uv run alembic upgrade head
uv run uvicorn purrfolio.main:create_app --factory --reload   # API :8000
uv run python -m purrfolio.worker                             # in a second shell
```

The web app needs [Node](https://nodejs.org) 24. In another shell:

```powershell
cd web
npm ci
npm run dev   # http://localhost:5173
```

Demo cats: `cd api; uv run python scripts/seed_dev.py`. They use the photos in `data/stock`, or drawn ones if that folder is empty. Login codes appear in the API's log.

Tests: `cd api; uv run pytest` and `cd web; npm test`

End-to-end tests: `cd web; npm run e2e`. They need Chrome, the Postgres from above and Docker. They use a database, ports and folders of their own, and run the built app under the production Content-Security-Policy.

## Running it

A tag `v*` builds the images and publishes them to GHCR (`.github/workflows/release.yml`). A server runs them with `deploy/docker-compose.prod.yml` behind Caddy. Everything else, from preparing the server to backups and restores, is in [`docs/operations.md`](docs/operations.md) and [`deploy/restore.md`](deploy/restore.md).

## First steps

1. Open the app and log in with the address from `OPERATOR_EMAIL`. That account runs the app.
2. "Admin", "Settings": add the links to your legal notice and privacy policy. Decide whether new cats appear at once or wait for approval.
3. "Admin", "Team", "Invite": rescuers look after their own cats, admins after everything. They get an email and log in with their address.

## Your rescue

Set `ORG_NAME` and `REGIONS` in `.env`. To show your logo, serve it as `/branding/logo.svg` next to the built web app (in production: `${DATA_ROOT}/web/branding/logo.svg`). Set `SOURCE_URL` to where your code is published: the AGPL asks you to offer it to everyone who uses the app, and the footer links to it.

## Project docs

- `PRODUCT.md`: what this is and for whom
- `DESIGN.md`: how it looks and why
- `CONTRIBUTING.md`: development workflow and rules
- `SECURITY.md`: how to report vulnerabilities

## License

AGPL-3.0. See `LICENSE`.
