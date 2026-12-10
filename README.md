# Purrfolio

Cat profiles for animal rescues: rescuers maintain their cats' photos, videos and details from their phones; adopters browse and ask questions.

Built first for Hope for Paws Kreta e.V. Open source under AGPL-3.0.

Status: early development.

## Development

Requirements: [uv](https://docs.astral.sh/uv/), Docker, ffmpeg (`winget install Gyan.FFmpeg`).

```powershell
Copy-Item .env.example .env   # then fill in SECRET_KEY, OPERATOR_EMAIL and HOOK_SECRET
docker compose --env-file .env -f deploy/docker-compose.dev.yml up -d   # Postgres :5433, tusd :1080
cd api
uv sync
uv run alembic upgrade head
uv run uvicorn purrfolio.main:create_app --factory --reload   # API :8000
uv run python -m purrfolio.worker                             # in a second shell
```

Tests: `cd api; uv run pytest`

## Project docs

- `CONTRIBUTING.md`: development workflow and rules
- `SECURITY.md`: how to report vulnerabilities

## License

AGPL-3.0. See `LICENSE`.
