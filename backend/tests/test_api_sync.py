from __future__ import annotations

import asyncio
import json
import logging
import sqlite3
import uuid
from collections.abc import Sequence
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.api.routes import sync as rotas_sync
from app.models.academic import Aluno, PeriodoLetivo, RegistroAcademico, Turma
from app.models.audit import AuditLog
from app.models.enums import AcaoAuditoria, ModoColetor, PerfilUsuario, StatusSync, TipoSync
from app.models.sync import Snapshot, SyncJob
from scraper.base import AoProgredir, BaseSigeCollector, ConfigColetor
from scraper.mock import MockSigeCollector
from scraper.models import CredenciaisSige, PacoteTurma, PeriodoColetado, TurmaColetada
from tests.conftest import Api, Catalogo, FabricaApi

USUARIO_SIGE = "usuario.sige.da.secretaria"
SENHA_SIGE = "SenhaDoSige#Ultra2026"
CREDENCIAIS = {"usuario": USUARIO_SIGE, "senha": SENHA_SIGE}


def ler_sse(texto: str) -> list[dict[str, Any]]:
    eventos = []
    for bloco in texto.split("\n\n"):
        campos = dict(
            linha.split(": ", 1) for linha in bloco.splitlines() if not linha.startswith(":")
        )
        if "data" in campos:
            evento = json.loads(campos["data"])
            assert campos["event"] == evento["tipo"]
            assert int(campos["id"]) == evento["seq"]
            eventos.append(evento)
    return eventos


async def esperar(api: Api, job_id: str) -> None:
    async with asyncio.timeout(30):
        await api.sync.aguardar(uuid.UUID(job_id))


async def disparar(api: Api, cabecalho: dict[str, str], **corpo: Any) -> dict[str, Any]:
    corpo.setdefault("credenciais", CREDENCIAIS)
    r = await api.client.post("/api/sync", headers=cabecalho, json=corpo)
    assert r.status_code == 202, r.text
    return dict(r.json())


async def contar(api: Api, modelo: Any, *filtros: Any) -> int:
    async with api.sm() as s:
        return int(await s.scalar(select(func.count()).select_from(modelo).where(*filtros)) or 0)


class Portao:
    """Segura o coletor no início de cada turma até o teste liberar."""

    def __init__(self) -> None:
        self.chegou = asyncio.Event()
        self.liberar = asyncio.Event()
        self.credenciais: list[CredenciaisSige] = []

    def fabrica(self, _modo: str, config: ConfigColetor) -> BaseSigeCollector:
        return ColetorControlado(config, self)


class ColetorControlado(MockSigeCollector):
    def __init__(self, config: ConfigColetor, portao: Portao) -> None:
        super().__init__(config)
        self._portao = portao

    async def autenticar(self, credenciais: CredenciaisSige) -> None:
        self._portao.credenciais.append(credenciais)
        await super().autenticar(credenciais)

    async def coletar_turma(
        self, turma: TurmaColetada, periodos: Sequence[PeriodoColetado], ao_progredir: AoProgredir
    ) -> PacoteTurma:
        self._portao.chegou.set()
        await self._portao.liberar.wait()
        return await super().coletar_turma(turma, periodos, ao_progredir)


async def test_sincronizacao_completa_com_progresso_ao_vivo(
    api: Api, db_url: URL, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    disparo = await api.client.post(
        "/api/sync", headers=gestor, json={"tipo": "completa", "credenciais": CREDENCIAIS}
    )
    assert disparo.status_code == 202
    job = disparo.json()
    assert job["status"] in ("na_fila", "executando")
    assert job["modo_coletor"] == "mock"
    assert job["solicitado_por_nome"] == "Gestor"
    assert job["filtros"] == {"ano_letivo": 2026, "periodos": None, "turmas": None}

    stream = await api.client.get(f"/api/sync/{job['id']}/stream", headers=gestor)
    assert stream.status_code == 200
    assert stream.headers["content-type"].startswith("text/event-stream")
    assert stream.text.startswith("retry: 3000")
    eventos = ler_sse(stream.text)
    assert [e["seq"] for e in eventos] == list(range(1, len(eventos) + 1))
    assert eventos[-1]["tipo"] == "fim"
    assert eventos[-1]["status"] == "concluida"
    assert eventos[-1]["progresso"] == 100
    progresso = [e["progresso"] for e in eventos]
    assert progresso == sorted(progresso)
    turmas_vistas = {e["turma"] for e in eventos if e["tipo"] == "progresso" and e["turma"]}
    assert turmas_vistas == {"1º Ano A", "1º Ano B", "2º Ano A", "2º Ano B", "3º Ano A", "3º Ano B"}
    assert any("credenciais foram descartadas" in e["mensagem"] for e in eventos)
    assert any(e["nivel"] == "aviso" and "ainda não lançadas" in e["mensagem"] for e in eventos)

    final = (await api.client.get(f"/api/sync/{job['id']}", headers=gestor)).json()
    assert final["status"] == "concluida"
    assert final["progresso"] == 100
    assert final["mensagem_erro"] is None
    estat = final["estatisticas"]
    assert estat["turmas"] == 6
    assert estat["periodos"] == [1, 2, 3, 4]
    assert estat["registros"] > 3000

    assert await contar(api, RegistroAcademico, RegistroAcademico.is_current) == estat["registros"]
    assert await contar(api, Turma, Turma.ativa) == 6
    assert await contar(api, Aluno) == estat["alunos"]
    assert await contar(api, PeriodoLetivo) == 4
    async with api.sm() as s:
        snapshot = await s.scalar(select(Snapshot))
        assert snapshot is not None
        assert str(snapshot.sync_job_id) == job["id"]
        assert snapshot.total_registros == estat["registros"]
        acoes = set(await s.scalars(select(AuditLog.acao)))
    assert {AcaoAuditoria.SYNC_DISPARADA, AcaoAuditoria.SYNC_FINALIZADA} <= acoes

    # LGPD: as credenciais do SIGE não podem existir em lugar nenhum.
    assert db_url.database is not None
    with sqlite3.connect(db_url.database) as conn:
        dump = "\n".join(conn.iterdump())
    for segredo in (USUARIO_SIGE, SENHA_SIGE):
        assert segredo not in dump
        assert segredo not in caplog.text
        assert segredo not in stream.text
        assert segredo not in disparo.text


async def test_incremental_preserva_historico(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    completa = await disparar(api, gestor, tipo="completa")
    await esperar(api, completa["id"])
    atuais = await contar(api, RegistroAcademico, RegistroAcademico.is_current)
    total = await contar(api, RegistroAcademico)
    async with api.sm() as s:
        p3 = await s.scalar(select(PeriodoLetivo.id).where(PeriodoLetivo.ordem == 3))
    do_p3 = await contar(api, RegistroAcademico, RegistroAcademico.periodo_id == p3)

    inc = await disparar(api, gestor, tipo="incremental", periodos=[3])
    await esperar(api, inc["id"])
    resultado = (await api.client.get(f"/api/sync/{inc['id']}", headers=gestor)).json()
    assert resultado["status"] == "concluida"
    assert resultado["estatisticas"]["periodos"] == [3]

    assert await contar(api, RegistroAcademico, RegistroAcademico.is_current) == atuais
    assert await contar(api, RegistroAcademico) == total + do_p3
    async with api.sm() as s:
        snaps = (await s.scalars(select(Snapshot).order_by(Snapshot.id))).all()
        assert [x.tipo for x in snaps] == [TipoSync.COMPLETA, TipoSync.INCREMENTAL]
        assert snaps[1].escopo["periodo_ordens"] == [3]
        # Do 1º snapshot, só o 3º período deixou de ser atual; o resto continua valendo.
        antigos_p3_atuais = await s.scalar(
            select(func.count())
            .select_from(RegistroAcademico)
            .where(
                RegistroAcademico.snapshot_id == snaps[0].id,
                RegistroAcademico.periodo_id == p3,
                RegistroAcademico.is_current,
            )
        )
        assert antigos_p3_atuais == 0
        antigos_atuais = await s.scalar(
            select(func.count())
            .select_from(RegistroAcademico)
            .where(RegistroAcademico.snapshot_id == snaps[0].id, RegistroAcademico.is_current)
        )
        assert antigos_atuais == atuais - do_p3

    so_1a = await disparar(api, gestor, tipo="incremental", turmas=["2026-1A", "2026-ZZ"])
    await esperar(api, so_1a["id"])
    resultado = (await api.client.get(f"/api/sync/{so_1a['id']}", headers=gestor)).json()
    assert resultado["status"] == "concluida"
    assert resultado["estatisticas"]["turmas"] == 1
    assert await contar(api, RegistroAcademico, RegistroAcademico.is_current) == atuais
    assert await contar(api, Turma, Turma.ativa) == 6  # incremental não desativa turmas


async def test_validacao_do_pedido_de_sincronizacao(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    invalidos: list[dict[str, Any]] = [
        {"tipo": "incremental", "credenciais": CREDENCIAIS},
        {"tipo": "completa", "periodos": [1], "credenciais": CREDENCIAIS},
        {"tipo": "completa", "credenciais": {"usuario": USUARIO_SIGE, "senha": ""}},
        {"tipo": "completa"},
        {"tipo": "incremental", "periodos": [9], "credenciais": CREDENCIAIS},
    ]
    for corpo in invalidos:
        r = await api.client.post("/api/sync", headers=gestor, json=corpo)
        assert r.status_code == 422, corpo
        assert SENHA_SIGE not in r.text
    assert await contar(api, SyncJob) == 0


@pytest.mark.parametrize(
    ("usuario", "senha", "trecho"),
    [("secretaria", "errada", "Usuário ou senha do SIGE inválidos"), ("captcha", "x", "CAPTCHA")],
)
async def test_falha_de_login_no_sige(api: Api, usuario: str, senha: str, trecho: str) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    job = await disparar(api, gestor, credenciais={"usuario": usuario, "senha": senha})
    await esperar(api, job["id"])
    final = (await api.client.get(f"/api/sync/{job['id']}", headers=gestor)).json()
    assert final["status"] == "falhou"
    assert trecho in final["mensagem_erro"]
    assert await contar(api, Snapshot) == 0


async def test_sessao_expirada_nao_grava_dados_parciais(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    job = await disparar(api, gestor, credenciais={"usuario": "expira", "senha": "x"})
    eventos = ler_sse((await api.client.get(f"/api/sync/{job['id']}/stream", headers=gestor)).text)
    assert eventos[-1]["tipo"] == "fim"
    assert eventos[-1]["nivel"] == "erro"
    assert "sessão do SIGE expirou" in eventos[-1]["mensagem"]
    assert await contar(api, Snapshot) == 0
    assert await contar(api, RegistroAcademico) == 0
    assert await contar(api, Aluno) == 0


async def test_cancelamento_durante_a_coleta(fabrica_api: FabricaApi) -> None:
    portao = Portao()
    api = await fabrica_api(fabrica_coletor=portao.fabrica)
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    job = await disparar(api, gestor)
    async with asyncio.timeout(10):
        await portao.chegou.wait()

    r = await api.client.post(f"/api/sync/{job['id']}/cancelar", headers=gestor)
    assert r.status_code == 200
    portao.liberar.set()
    await esperar(api, job["id"])

    final = (await api.client.get(f"/api/sync/{job['id']}", headers=gestor)).json()
    assert final["status"] == "cancelada"
    assert "Nenhum dado desta coleta foi gravado" in final["mensagem_erro"]
    assert await contar(api, Snapshot) == 0
    assert all(c.descartadas for c in portao.credenciais)
    assert await contar(api, AuditLog, AuditLog.acao == AcaoAuditoria.SYNC_CANCELADA) == 1

    de_novo = await api.client.post(f"/api/sync/{job['id']}/cancelar", headers=gestor)
    assert de_novo.status_code == 409
    assert de_novo.json()["codigo"] == "sync_finalizada"


async def test_fila_com_uma_execucao_por_vez(
    fabrica_api: FabricaApi, monkeypatch: pytest.MonkeyPatch
) -> None:
    criadas: list[CredenciaisSige] = []

    class Rastreada(CredenciaisSige):
        def __init__(self, usuario: str, senha: str) -> None:
            super().__init__(usuario, senha)
            criadas.append(self)

    monkeypatch.setattr(rotas_sync, "CredenciaisSige", Rastreada)
    portao = Portao()
    api = await fabrica_api(fabrica_coletor=portao.fabrica, sync_max_fila=1)
    ana = await api.novo_usuario_logado("ana@escola.local")
    bia = await api.novo_usuario_logado("bia@escola.local")
    caio = await api.novo_usuario_logado("caio@escola.local")

    primeiro = await disparar(api, ana)
    async with asyncio.timeout(10):
        await portao.chegou.wait()
    segundo = await disparar(api, bia)
    assert segundo["status"] == "na_fila"
    assert segundo["posicao_fila"] == 1

    repetido = await api.client.post(
        "/api/sync", headers=ana, json={"tipo": "completa", "credenciais": CREDENCIAIS}
    )
    assert repetido.status_code == 409
    assert repetido.json()["codigo"] == "sync_em_andamento"
    assert repetido.json()["job_id"] == primeiro["id"]
    cheio = await api.client.post(
        "/api/sync", headers=caio, json={"tipo": "completa", "credenciais": CREDENCIAIS}
    )
    assert cheio.status_code == 409
    assert cheio.json()["codigo"] == "fila_cheia"

    status = (await api.client.get("/api/sync/status", headers=caio)).json()
    assert status["em_execucao"]["id"] == primeiro["id"]
    assert [j["id"] for j in status["na_fila"]] == [segundo["id"]]

    # Cancelar quem está na fila interrompe na hora (credenciais não ficam esperando).
    r = await api.client.post(f"/api/sync/{segundo['id']}/cancelar", headers=caio)
    assert r.status_code == 200
    await esperar(api, segundo["id"])
    assert (await api.client.get(f"/api/sync/{segundo['id']}", headers=caio)).json()[
        "status"
    ] == "cancelada"

    portao.liberar.set()
    await esperar(api, primeiro["id"])
    final = (await api.client.get("/api/sync/status", headers=caio)).json()
    assert final["em_execucao"] is None and final["na_fila"] == []
    assert final["ultima_concluida"]["id"] == primeiro["id"]
    assert len(criadas) == 4
    assert all(c.descartadas for c in criadas)


async def test_permissoes_da_sincronizacao(api: Api, catalogo: Catalogo) -> None:
    coord = await api.novo_usuario_logado(
        "coord@escola.local", PerfilUsuario.COORDENACAO, escopos=[{"curso_id": catalogo.curso_a}]
    )
    prof = await api.novo_usuario_logado(
        "prof@escola.local",
        PerfilUsuario.PROFESSOR,
        escopos=[{"turma_id": catalogo.turma_a1, "disciplina_id": catalogo.mat}],
    )
    corpo = {"tipo": "completa", "credenciais": CREDENCIAIS}
    for cabecalho in (coord, prof):
        r = await api.client.post("/api/sync", headers=cabecalho, json=corpo)
        assert r.status_code == 403
    assert (await api.client.get("/api/sync", headers=coord)).status_code == 200
    assert (await api.client.get("/api/sync", headers=prof)).status_code == 403
    assert (await api.client.get("/api/sync/status", headers=prof)).status_code == 200
    job_id = uuid.uuid4()
    assert (await api.client.get(f"/api/sync/{job_id}/stream", headers=prof)).status_code == 403
    assert (await api.client.get(f"/api/sync/{job_id}/stream", headers=coord)).status_code == 404
    assert (await api.client.post("/api/sync", json=corpo)).status_code == 401


async def test_stream_de_execucao_antiga_e_reconexao(api: Api) -> None:
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    async with api.sm() as s:
        antigo = SyncJob(
            tipo=TipoSync.COMPLETA,
            status=StatusSync.CONCLUIDA,
            modo_coletor=ModoColetor.MOCK,
            filtros={},
            progresso=100,
            etapa_atual="Concluída",
            estatisticas={"turmas": 6},
        )
        s.add(antigo)
        await s.commit()
    eventos = ler_sse((await api.client.get(f"/api/sync/{antigo.id}/stream", headers=gestor)).text)
    assert len(eventos) == 1
    assert eventos[0]["tipo"] == "fim"
    assert eventos[0]["estatisticas"] == {"turmas": 6}

    job = await disparar(api, gestor)
    await esperar(api, job["id"])
    todos = ler_sse((await api.client.get(f"/api/sync/{job['id']}/stream", headers=gestor)).text)
    retomados = ler_sse(
        (
            await api.client.get(
                f"/api/sync/{job['id']}/stream", headers=gestor | {"Last-Event-ID": "5"}
            )
        ).text
    )
    assert retomados == [e for e in todos if e["seq"] > 5]

    historico = (await api.client.get("/api/sync", headers=gestor, params={"limite": 1})).json()
    assert [j["id"] for j in historico] == [job["id"]]


async def test_recupera_sincronizacoes_interrompidas(
    engine: AsyncEngine, fabrica_api: FabricaApi
) -> None:
    sm = async_sessionmaker(engine, expire_on_commit=False)
    async with sm() as s:
        presos = [
            SyncJob(tipo=TipoSync.COMPLETA, status=st, modo_coletor=ModoColetor.MOCK, filtros={})
            for st in (StatusSync.EXECUTANDO, StatusSync.NA_FILA)
        ]
        s.add_all(presos)
        await s.commit()
    await fabrica_api()
    async with sm() as s:
        for job in presos:
            atualizado = await s.get(SyncJob, job.id, populate_existing=True)
            assert atualizado is not None
            assert atualizado.status is StatusSync.FALHOU
            assert "reiniciado" in (atualizado.mensagem_erro or "")
            assert atualizado.finalizado_em is not None


async def test_modo_playwright_exige_url_do_sige(fabrica_api: FabricaApi) -> None:
    api = await fabrica_api(sige_collector_mode="playwright", sige_base_url="[URL_DO_SIGE]")
    gestor = await api.novo_usuario_logado("gestor@escola.local")
    r = await api.client.post(
        "/api/sync", headers=gestor, json={"tipo": "completa", "credenciais": CREDENCIAIS}
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "sige_nao_configurado"
    assert await contar(api, SyncJob) == 0
