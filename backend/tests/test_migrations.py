"""A migração Alembic cria exatamente o esquema dos modelos e é reversível."""

from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect
from sqlalchemy.engine import URL

import app.models  # noqa: F401
from app.db.base import Base

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _config(url: URL) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.attributes["database_url"] = url.render_as_string(hide_password=False)
    cfg.attributes["configure_logger"] = False
    return cfg


def _sync_url(db_url: URL) -> URL:
    return db_url.set(drivername="sqlite")


def test_upgrade_cria_todas_as_tabelas_e_downgrade_remove(db_url: URL):
    cfg = _config(db_url)
    command.upgrade(cfg, "head")

    engine = create_engine(_sync_url(db_url))
    try:
        tabelas = set(inspect(engine).get_table_names())
        assert set(Base.metadata.tables) <= tabelas
        assert "alembic_version" in tabelas

        command.downgrade(cfg, "base")
        restantes = set(inspect(engine).get_table_names()) - {"alembic_version"}
        assert restantes == set()
    finally:
        engine.dispose()


def test_migracao_sincronizada_com_os_modelos(db_url: URL):
    """Falha se alguém alterar um modelo sem gerar a migração correspondente."""
    command.upgrade(_config(db_url), "head")
    engine = create_engine(_sync_url(db_url))
    try:
        with engine.connect() as conn:
            contexto = MigrationContext.configure(conn, opts={"compare_type": True})
            diferencas = compare_metadata(contexto, Base.metadata)
        assert diferencas == [], f"Modelos e migrações divergem: {diferencas}"
    finally:
        engine.dispose()


def test_indices_parciais_existem(db_url: URL):
    command.upgrade(_config(db_url), "head")
    engine = create_engine(_sync_url(db_url))
    try:
        insp = inspect(engine)
        idx_registros = {i["name"]: i for i in insp.get_indexes("registros_academicos")}
        idx_jobs = {i["name"]: i for i in insp.get_indexes("sync_jobs")}
        assert idx_registros["uq_registro_atual"]["unique"]
        assert idx_jobs["uq_sync_job_unico_executando"]["unique"]
    finally:
        engine.dispose()
