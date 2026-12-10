# Purrfolio

Cat profiles for animal rescues: rescuers maintain their cats' photos, videos and details from their phones; adopters browse and ask questions.

Built first for Hope for Paws Kreta e.V. Open source under AGPL-3.0.

Status: early development.

## Development

Requirements: [uv](https://docs.astral.sh/uv/), Docker.

```powershell
docker compose -f deploy/docker-compose.dev.yml up -d   # Postgres on localhost:5433
Copy-Item .env.example .env                              # then fill in SECRET_KEY and OPERATOR_EMAIL
cd api
uv sync
uv run alembic upgrade head
uv run uvicorn purrfolio.main:create_app --factory --reload
```

Tests: `cd api; uv run pytest`

## Project docs

- `CONTRIBUTING.md`: development workflow and rules
- `SECURITY.md`: how to report vulnerabilities

## License

AGPL-3.0. See `LICENSE`.
