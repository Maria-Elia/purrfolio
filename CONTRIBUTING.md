# Contributing

Thanks for your interest in Purrfolio.

## Development setup

See the README. In short: Docker for Postgres, `uv` for Python.

```powershell
docker compose -f deploy/docker-compose.dev.yml up -d
cd api
uv sync
uv run pytest
```

## Before opening a pull request

- `uv run ruff check`, `uv run ruff format --check`, `uv run mypy` and `uv run pytest` pass.
- New behaviour has tests. Every access rule and every deletion rule must have a test.
- Access rules go into `api/src/purrfolio/policy.py` only.
- Schema changes come with an Alembic migration; `tests/test_migrations.py` fails otherwise.
- In `web/`: `npm run lint`, `npm run format:check`, `npm run typecheck` and `npm test` pass.
- After changing the API: `uv run python scripts/export_openapi.py` in `api/`, then `npm run types` in `web/`.
- Never commit `.env` or any secret.

## License and contributor agreement

Purrfolio is licensed under AGPL-3.0. Contributions require signing a Contributor License Agreement (CLA Assistant asks you on your first pull request). It lets the maintainer keep the project's licensing flexible; your contribution stays credited to you.
