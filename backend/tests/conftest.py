from __future__ import annotations

import os
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from contextlib import AsyncExitStack
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

# Isola os testes de um eventual backend/.env do desenvolvedor.
os.environ["ENVIRONMENT"] = "test"
os.environ["SEED_ADMIN_PASSWORD"] = ""

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app.models  # noqa: F401
from app.core.config import Settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.session import build_engine
from app.main import create_app
from app.models.academic import Curso, Disciplina, OfertaDisciplina, Turma
from app.models.enums import PerfilUsuario, TipoSync
from app.models.user import EscopoAcesso, User
from app.services.sync import GerenciadorSync
from app.services.sync.persistencia import persistir_coleta
from scraper.base import ConfigColetor
from scraper.mock import MockSigeCollector
from scraper.models import CredenciaisSige


@pytest.fixture
def db_url(tmp_path: Path) -> URL:
    return URL.create("sqlite+aiosqlite", database=str(tmp_path / "teste.db"))


@pytest_asyncio.fixture
async def engine(db_url: URL) -> AsyncIterator[AsyncEngine]:
    eng = build_engine(db_url)
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield eng
    await eng.dispose()


@pytest_asyncio.fixture
async def session(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    maker = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    async with maker() as s:
        yield s


# ---------------------------------------------------------------------------- API
SENHA_PADRAO = "SenhaForte123"


def settings_teste(**ajustes: Any) -> Settings:
    base: dict[str, Any] = {
        "environment": "test",
        "jwt_secret_key": "segredo-de-teste-" + "x" * 40,
        "sige_collector_mode": "mock",
        "mock_delay_seconds": 0,
        "sige_request_delay_seconds": 0,
        "ano_letivo_atual": 2026,
        "login_max_tentativas": 3,
        "sync_max_fila": 1,
    }
    base.update(ajustes)
    return Settings(_env_file=None, **base)


@dataclass
class Api:
    app: FastAPI
    client: httpx.AsyncClient
    sm: async_sessionmaker[AsyncSession]
    settings: Settings

    @property
    def sync(self) -> GerenciadorSync:
        return cast(GerenciadorSync, self.app.state.sync)

    async def criar_usuario(
        self,
        email: str,
        perfil: PerfilUsuario = PerfilUsuario.GESTAO,
        *,
        senha: str = SENHA_PADRAO,
        deve_trocar_senha: bool = False,
        escopos: Sequence[dict[str, int]] = (),
    ) -> int:
        async with self.sm() as s:
            usuario = User(
                email=email,
                nome=email.split("@")[0].title(),
                perfil=perfil,
                password_hash=hash_password(senha),
                deve_trocar_senha=deve_trocar_senha,
                escopos=[EscopoAcesso(**e) for e in escopos],
            )
            s.add(usuario)
            await s.commit()
            return usuario.id

    async def login(self, email: str, senha: str = SENHA_PADRAO) -> dict[str, str]:
        resposta = await self.client.post("/api/auth/login", json={"email": email, "senha": senha})
        assert resposta.status_code == 200, resposta.text
        return {"Authorization": f"Bearer {resposta.json()['access_token']}"}

    async def novo_usuario_logado(
        self, email: str, perfil: PerfilUsuario = PerfilUsuario.GESTAO, **kw: Any
    ) -> dict[str, str]:
        await self.criar_usuario(email, perfil, **kw)
        return await self.login(email)


FabricaApi = Callable[..., Awaitable[Api]]


@pytest_asyncio.fixture
async def fabrica_api(engine: AsyncEngine) -> AsyncIterator[FabricaApi]:
    pilha = AsyncExitStack()
    sm = async_sessionmaker(engine, expire_on_commit=False)

    async def criar(*, fabrica_coletor: Any = None, **ajustes: Any) -> Api:
        settings = settings_teste(**ajustes)
        app = create_app(settings, sessionmaker=sm, fabrica_coletor=fabrica_coletor)
        await pilha.enter_async_context(app.router.lifespan_context(app))
        client = await pilha.enter_async_context(
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://teste")
        )
        return Api(app, client, sm, settings)

    yield criar
    await pilha.aclose()


@pytest_asyncio.fixture
async def api(fabrica_api: FabricaApi) -> Api:
    return await fabrica_api()


@dataclass(frozen=True)
class Catalogo:
    curso_a: int
    curso_b: int
    turma_a1: int  # curso A
    turma_a2: int  # curso A
    turma_b1: int  # curso B
    mat: int
    lp: int


async def popular_catalogo(sm: async_sessionmaker[AsyncSession]) -> Catalogo:
    async with sm() as s:
        curso_a = Curso(codigo_sige="CA", nome="Curso A")
        curso_b = Curso(codigo_sige="CB", nome="Curso B")
        a1 = Turma(codigo_sige="A1", ano_letivo=2026, nome="Turma A1", curso=curso_a)
        a2 = Turma(codigo_sige="A2", ano_letivo=2026, nome="Turma A2", curso=curso_a)
        b1 = Turma(codigo_sige="B1", ano_letivo=2026, nome="Turma B1", curso=curso_b)
        mat = Disciplina(codigo_sige="MAT", nome="Matemática")
        lp = Disciplina(codigo_sige="LP", nome="Língua Portuguesa")
        s.add_all([curso_a, curso_b, a1, a2, b1, mat, lp])
        await s.flush()
        s.add_all(
            [
                OfertaDisciplina(turma_id=a1.id, disciplina_id=mat.id),
                OfertaDisciplina(turma_id=a1.id, disciplina_id=lp.id),
                OfertaDisciplina(turma_id=a2.id, disciplina_id=mat.id),
                OfertaDisciplina(turma_id=b1.id, disciplina_id=lp.id),
            ]
        )
        await s.commit()
        return Catalogo(curso_a.id, curso_b.id, a1.id, a2.id, b1.id, mat.id, lp.id)


@pytest_asyncio.fixture
async def catalogo(api: Api) -> Catalogo:
    return await popular_catalogo(api.sm)


async def popular_com_mock(sm: async_sessionmaker[AsyncSession]) -> MockSigeCollector:
    """Grava o cenário completo do coletor simulado (devolve o coletor, com o gabarito)."""
    coletor = MockSigeCollector(ConfigColetor(mock_intervalo_s=0))
    await coletor.autenticar(CredenciaisSige("teste", "teste"))
    periodos = await coletor.listar_periodos(2026)

    async def sem_progresso(_d: str, _f: float) -> None:
        return None

    pacotes = [
        await coletor.coletar_turma(t, periodos, sem_progresso)
        for t in await coletor.listar_turmas(2026)
    ]
    async with sm() as s:
        await persistir_coleta(
            s, job_id=None, ano_letivo=2026, tipo=TipoSync.COMPLETA,
            periodos=periodos, periodos_coletados=periodos, pacotes=pacotes,
        )  # fmt: skip
        await s.commit()
    return coletor


@pytest_asyncio.fixture
async def gabarito(api: Api) -> MockSigeCollector:
    return await popular_com_mock(api.sm)
