"""Ambiente do Alembic (assíncrono, compatível com SQLite e PostgreSQL).

Ordem de resolução da URL:
1. `config.attributes["database_url"]` (uso programático, ex.: testes);
2. `alembic -x dburl=<url> ...`;
3. `DATABASE_URL` via `app.core.config`.
"""

from __future__ import annotations

import asyncio
from logging.config import fileConfig
from typing import Any, Literal

from alembic import context
from alembic.autogenerate.api import AutogenContext
from sqlalchemy import pool
from sqlalchemy.engine import URL, Connection, make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.types import TypeDecorator

import app.models  # noqa: F401 - registra os modelos no metadata
from app.core.config import get_settings
from app.db.base import Base

config = context.config
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def _resolver_url() -> URL:
    url = config.attributes.get("database_url") or context.get_x_argument(as_dictionary=True).get(
        "dburl"
    )
    return make_url(url) if url else get_settings().database_url_resolved


def _render_item(type_: str, obj: Any, autogen_context: AutogenContext) -> str | Literal[False]:
    """Renderiza TypeDecorators pelo tipo base: migrações não dependem do código da app."""
    if type_ == "type" and isinstance(obj, TypeDecorator):
        return f"sa.{obj.impl!r}"
    return False


def _configurar(**kwargs: Any) -> None:
    context.configure(
        target_metadata=target_metadata,
        render_as_batch=True,  # ALTER TABLE seguro no SQLite (no-op no PostgreSQL)
        compare_type=True,
        render_item=_render_item,
        **kwargs,
    )


def run_migrations_offline() -> None:
    _configurar(
        url=_resolver_url().render_as_string(hide_password=False),
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def _executar(connection: Connection) -> None:
    # Sem `PRAGMA foreign_keys=ON` aqui: recriações de tabela em modo batch com FKs
    # ativas no SQLite podem disparar exclusões em cascata indesejadas.
    _configurar(connection=connection)
    with context.begin_transaction():
        context.run_migrations()


async def _run_async_migrations() -> None:
    engine = create_async_engine(_resolver_url(), poolclass=pool.NullPool)
    async with engine.connect() as connection:
        await connection.run_sync(_executar)
    await engine.dispose()


def run_migrations_online() -> None:
    conexao_existente = config.attributes.get("connection")
    if conexao_existente is not None:
        _executar(conexao_existente)
    else:
        asyncio.run(_run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
