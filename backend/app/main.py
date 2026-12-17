"""Aplicação FastAPI do SIGE Conselho.

Rodar (desenvolvimento):  uvicorn app.main:app --reload
Use um único processo: a fila de sincronização e o progresso ao vivo ficam em memória.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app import __version__
from app.api.router import api_router
from app.core.config import Settings, get_settings
from app.core.errors import registrar_handlers
from app.core.logging import configurar_logging
from app.core.rate_limit import LimitadorLogin
from app.db.session import build_engine
from app.services.sync import GerenciadorSync
from app.services.sync.gerenciador import FabricaColetor
from scraper import criar_coletor

logger = logging.getLogger(__name__)

_CABECALHOS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
}


class CabecalhosSeguranca:
    """Middleware ASGI puro (não interfere no streaming do SSE)."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        caminho: str = scope["path"]
        sem_cache = caminho.startswith("/api/") and not caminho.startswith("/api/docs")

        async def enviar(mensagem: Message) -> None:
            if mensagem["type"] == "http.response.start":
                cabecalhos = MutableHeaders(scope=mensagem)
                for nome, valor in _CABECALHOS.items():
                    cabecalhos.setdefault(nome, valor)
                if sem_cache:
                    cabecalhos.setdefault("Cache-Control", "no-store")
            await send(mensagem)

        await self.app(scope, receive, enviar)


def create_app(
    settings: Settings | None = None,
    *,
    sessionmaker: async_sessionmaker[AsyncSession] | None = None,
    fabrica_coletor: FabricaColetor | None = None,
) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if settings.environment != "test":
            configurar_logging(settings.log_level)
        engine = None
        sm = sessionmaker
        if sm is None:
            engine = build_engine(settings.database_url_resolved, echo=settings.db_echo)
            sm = async_sessionmaker(engine, expire_on_commit=False)

        app.state.settings = settings
        app.state.sessionmaker = sm
        app.state.limitador_login = LimitadorLogin(
            settings.login_max_tentativas, settings.login_bloqueio_minutos * 60
        )
        gerenciador = GerenciadorSync(
            sm, settings, fabrica_coletor=fabrica_coletor or criar_coletor
        )
        app.state.sync = gerenciador

        orfaos = await gerenciador.recuperar_orfaos()
        if orfaos:
            logger.warning("%d sincronização(ões) interrompida(s) marcada(s) como falha.", orfaos)
        logger.info(
            "%s %s iniciado (ambiente=%s, coletor=%s)",
            settings.app_name, __version__, settings.environment, settings.sige_collector_mode,
        )  # fmt: skip
        try:
            yield
        finally:
            await gerenciador.encerrar()
            if engine is not None:
                await engine.dispose()

    app = FastAPI(
        title=settings.app_name,
        version=__version__,
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=False,  # autenticação por Bearer token, sem cookies
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Last-Event-ID"],
        expose_headers=["Content-Disposition", "Retry-After"],
    )

    app.add_middleware(CabecalhosSeguranca)
    registrar_handlers(app)
    app.include_router(api_router, prefix="/api")
    return app


app = create_app()
