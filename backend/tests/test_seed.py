from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.cli.seed import BancoNaoMigradoError, executar_seed, gerar_senha_aleatoria
from app.core.config import Settings
from app.core.security import SenhaFracaError, validar_forca_senha, verify_password
from app.models import AuditLog, ConfiguracaoInstitucional, User
from app.models.enums import AcaoAuditoria, PerfilUsuario, RegimeLetivo

SENHA = "SenhaDeTeste2026"


def _settings(**kw: Any) -> Settings:
    base: dict[str, Any] = {"environment": "test", "sige_base_url": "[URL_DO_SIGE]"}
    base.update(kw)
    return Settings(_env_file=None, **base)


def _senha_fixa(senha: str = SENHA, gerada: bool = False):
    chamadas: list[int] = []

    def obter() -> tuple[str, bool]:
        chamadas.append(1)
        return senha, gerada

    obter.chamadas = chamadas  # type: ignore[attr-defined]
    return obter


async def test_seed_cria_admin_e_configuracao(session: AsyncSession):
    settings = _settings(media_minima=6.5, regime_letivo="semestral", numero_periodos=2)
    resultado = await executar_seed(
        session,
        settings,
        email=" Admin@Escola.Local ",
        nome="Administrador",
        obter_senha=_senha_fixa(),
    )
    assert resultado.admin_criado and resultado.configuracao_criada
    assert resultado.senha_gerada is None

    admin = await session.scalar(select(User))
    assert admin is not None
    assert admin.email == "admin@escola.local"
    assert admin.perfil == PerfilUsuario.GESTAO
    assert admin.is_active and not admin.deve_trocar_senha
    assert admin.password_hash != SENHA and verify_password(SENHA, admin.password_hash)

    cfg = await session.get(ConfiguracaoInstitucional, 1)
    assert cfg is not None
    assert cfg.media_minima == 6.5
    assert cfg.regime_letivo == RegimeLetivo.SEMESTRAL and cfg.numero_periodos == 2
    assert cfg.sige_base_url is None  # placeholder não é gravado como URL


async def test_seed_e_idempotente_e_nao_pede_senha_de_novo(session: AsyncSession):
    settings = _settings()
    await executar_seed(
        session, settings, email="admin@escola.local", nome="A", obter_senha=_senha_fixa()
    )

    obter = _senha_fixa("OutraSenha2026")
    resultado = await executar_seed(
        session, settings, email="admin@escola.local", nome="A", obter_senha=obter
    )

    assert not resultado.admin_criado and not resultado.configuracao_criada
    assert obter.chamadas == []
    assert await session.scalar(select(func.count()).select_from(User)) == 1
    admin = await session.scalar(select(User))
    assert admin is not None and verify_password(SENHA, admin.password_hash)


async def test_redefinir_senha_invalida_tokens_antigos(session: AsyncSession):
    settings = _settings()
    await executar_seed(
        session, settings, email="admin@escola.local", nome="A", obter_senha=_senha_fixa()
    )
    admin = await session.scalar(select(User))
    assert admin is not None
    versao_anterior = admin.token_version

    resultado = await executar_seed(
        session,
        settings,
        email="admin@escola.local",
        nome="A",
        obter_senha=_senha_fixa("NovaSenha2026"),
        redefinir_senha=True,
    )
    assert resultado.senha_redefinida
    await session.refresh(admin)
    assert verify_password("NovaSenha2026", admin.password_hash)
    assert admin.token_version == versao_anterior + 1


async def test_senha_gerada_exige_troca_no_primeiro_acesso(session: AsyncSession):
    senha = gerar_senha_aleatoria()
    validar_forca_senha(senha)
    resultado = await executar_seed(
        session,
        _settings(),
        email="admin@escola.local",
        nome="A",
        obter_senha=_senha_fixa(senha, gerada=True),
    )
    assert resultado.senha_gerada == senha
    admin = await session.scalar(select(User))
    assert admin is not None and admin.deve_trocar_senha


async def test_seed_rejeita_senha_fraca_sem_gravar(session: AsyncSession):
    with pytest.raises(SenhaFracaError):
        await executar_seed(
            session,
            _settings(),
            email="admin@escola.local",
            nome="A",
            obter_senha=_senha_fixa("123"),
        )
    await session.rollback()
    assert await session.scalar(select(func.count()).select_from(User)) == 0


async def test_auditoria_do_seed_nao_contem_senha(session: AsyncSession):
    await executar_seed(
        session, _settings(), email="admin@escola.local", nome="A", obter_senha=_senha_fixa()
    )
    logs = (await session.scalars(select(AuditLog))).all()
    acoes = {log.acao for log in logs}
    assert acoes == {AcaoAuditoria.USUARIO_CRIADO, AcaoAuditoria.CONFIGURACAO_ALTERADA}
    serializado = json.dumps([log.detalhes for log in logs])
    assert SENHA not in serializado


async def test_seed_em_banco_nao_migrado(tmp_path):
    from sqlalchemy.engine import URL
    from sqlalchemy.ext.asyncio import async_sessionmaker

    from app.db.session import build_engine

    engine = build_engine(URL.create("sqlite+aiosqlite", database=str(tmp_path / "vazio.db")))
    try:
        async with async_sessionmaker(engine)() as s:
            with pytest.raises(BancoNaoMigradoError):
                await executar_seed(
                    s, _settings(), email="a@escola.local", nome="A", obter_senha=_senha_fixa()
                )
    finally:
        await engine.dispose()


def test_entrada_nula_nao_e_terminal_interativo():
    """Regressão: no Windows, NUL passa em isatty() e o getpass travaria esperando o console."""
    saida = subprocess.run(
        [sys.executable, "-c", "from app.cli.seed import terminal_interativo as t; print(t())"],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=60,
        cwd=Path(__file__).resolve().parents[1],
        check=True,
    )
    assert saida.stdout.strip() == "False"
