from fastapi import FastAPI

from purrfolio import health


def create_app() -> FastAPI:
    app = FastAPI(title="Purrfolio API", version="0.1.0")
    app.include_router(health.router)
    return app
